import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import * as ExcelJS from 'exceljs';
import { createWriteStream } from 'node:fs';
import { finished } from 'node:stream/promises';
import { DatabaseService } from '../../../core/database/database.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { bufalo, grupo, materialgenetico } from '../../../database/schema';
import { limitarReferenciasRebanho } from '../../../core/database/referencias-rebanho';
import { BufaloService } from '../../rebanho/bufalo/bufalo.service';
import { CreateBufaloDto } from '../../rebanho/bufalo/dto/create-bufalo.dto';
import { DataIngestionValidator } from '../validators/data-ingestion.validator';
import { MulterFile } from '../interfaces';
import { ImportResponseDto } from '../dto';

import { BrincoEmUsoException } from '../../rebanho/bufalo/brinco-em-uso.exception';

const colunas = [
  'nome',
  'brinco',
  'microchip',
  'dtNascimento',
  'nivelMaturidade',
  'sexo',
  'idRaca',
  'idGrupo',
  'idPai',
  'idMae',
  'status',
  'categoria',
  'origem',
  'brinco_original',
  'registro_prov',
  'registro_def',
  'id_pai_semen',
  'id_mae_ovulo',
] as const;
const propriedadesBanco: Record<string, string> = {
  brinco_original: 'brincoOriginal',
  registro_prov: 'registroProv',
  registro_def: 'registroDef',
  id_pai_semen: 'idPaiSemen',
  id_mae_ovulo: 'idMaeOvulo',
};
const TAMANHO_PAGINA_EXPORTACAO = 1000;
const TAMANHO_LOTE_IMPORTACAO = 250;

class BrincoDuplicadoError extends Error {
  constructor(
    readonly brinco: string,
    total?: number,
  ) {
    super(total === undefined
      ? `Já existe um cadastro com o brinco "${brinco}" nesta propriedade. Por gentileza, verifique.`
      : `Foram detectadas ${total} ocorrências do brinco "${brinco}" entre a planilha e os cadastros da propriedade. Por gentileza, verifique.`);
  }
}

@Injectable()
export class BufalosPlanilhaService {
  constructor(
    private readonly database: DatabaseService,
    private readonly animais: BufaloService,
    private readonly validator: DataIngestionValidator,
    private readonly auth: AuthHelperService,
  ) {}

  private async autorizar(propriedadeId: string, user: any) {
    const userId = await this.auth.getUserId(user);
    await this.validator.validatePropriedadeAccess(userId, propriedadeId);
  }

  async importar(propriedadeId: string, user: any, file: MulterFile): Promise<ImportResponseDto> {
    await this.autorizar(propriedadeId, user);
    this.validator.validateFile(file);
    await this.validator.checkRateLimit(propriedadeId);
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file.buffer as any);
    } catch {
      throw new HttpException('Planilha XLSX inválida.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new HttpException('Planilha sem conteúdo.', HttpStatus.UNPROCESSABLE_ENTITY);
    const headers = new Map<string, number>();
    sheet.getRow(1).eachCell((cell, index) => headers.set(String(cell.value ?? '').trim(), index));
    if (['nome', 'brinco', 'sexo'].some((c) => !headers.has(c)))
      throw new HttpException('Colunas obrigatórias: nome, brinco e sexo.', HttpStatus.UNPROCESSABLE_ENTITY);
    const existentes = await this.database.db.query.bufalo.findMany({
      where: and(eq(bufalo.idPropriedade, propriedadeId), isNull(bufalo.deletedAt)),
      columns: { brinco: true },
    });
    const brincos = new Set(existentes.map((a) => a.brinco?.trim().toLocaleLowerCase()).filter(Boolean));
    // Conta ocorrências existentes e linhas da planilha antes de iniciar as gravações.
    const ocorrencias = new Map<string, number>();
    const contar = (valor: unknown) => {
      if (valor == null || typeof valor === 'object') return;
      const chave = String(valor).trim().toLocaleLowerCase();
      if (chave) ocorrencias.set(chave, (ocorrencias.get(chave) ?? 0) + 1);
    };
    existentes.forEach((animal) => contar(animal.brinco));
    const colunaBrinco = headers.get('brinco')!;
    for (let linha = 2; linha <= sheet.rowCount; linha++) contar(sheet.getRow(linha).getCell(colunaBrinco).value);
    const resultado: ImportResponseDto = { totalRows: 0, imported: 0, skipped: 0, errors: [], warnings: [] };
    type Linha = { numero: number; dto: CreateBufaloDto; brinco: string; chave: string };
    const lote: Linha[] = [];
    const chavesNoLote = new Set<string>();
    const registrarErro = (numero: number, erro: unknown) => {
      resultado.skipped++;
      const duplicado = erro instanceof BrincoDuplicadoError ? erro.brinco : undefined;
      resultado.errors.push({
        row: numero,
        field: duplicado === undefined ? '' : 'brinco',
        value: duplicado ?? '',
        message: erro instanceof Error ? erro.message : 'Erro ao importar linha.',
      });
    };
    const registrarCriacao = (linha: Linha) => {
      brincos.add(linha.chave);
      resultado.imported++;
    };
    const criarUma = async (linha: Linha) => {
      try {
        await this.criarIndividual(linha.dto, linha.brinco, propriedadeId, user);
        registrarCriacao(linha);
      } catch (erro) {
        registrarErro(linha.numero, erro);
      }
    };
    const gravarLote = async () => {
      if (!lote.length) return;
      let gravados = new Set<string>();
      try {
        // Ordena as chaves de gravação para reduzir disputas entre importações concorrentes.
        const dtos = [...lote].sort((a, b) => a.chave.localeCompare(b.chave)).map(linha => linha.dto);
        gravados = new Set(await this.animais.criarLotePlanilha(propriedadeId, dtos, user));
      } catch {
        // Uma restrição pode reverter o lote inteiro. A gravação individual isola a linha inválida.
      }
      for (const linha of lote) {
        if (gravados.has(linha.brinco)) registrarCriacao(linha);
        else await criarUma(linha);
      }
      lote.length = 0;
      chavesNoLote.clear();
    };

    for (let n = 2; n <= sheet.rowCount; n++) {
      const row = sheet.getRow(n);
      if (!row.hasValues) continue;
      resultado.totalRows++;
      try {
        const dados: Record<string, unknown> = { idPropriedade: propriedadeId };
        for (const coluna of colunas) {
          const idx = headers.get(coluna);
          if (!idx) continue;
          const valor = row.getCell(idx).value;
          if (valor === null || valor === undefined || valor === '') continue;
          if (typeof valor === 'object' && !(valor instanceof Date)) throw new Error(`Valor inválido na coluna ${coluna}.`);
          if (coluna === 'status') {
            const texto = String(valor).toLowerCase().trim();
            if (!['true', 'false', '1', '0'].includes(texto)) throw new Error('Status deve ser true ou false.');
            dados[coluna] = texto === 'true' || texto === '1';
          } else dados[coluna] = valor instanceof Date ? valor : String(valor).trim();
        }
        const brinco = String(dados.brinco ?? '').trim();
        if (!brinco) throw new Error('Brinco é obrigatório.');
        const chave = brinco.toLocaleLowerCase();
        if (chavesNoLote.has(chave)) await gravarLote();
        if (brincos.has(chave)) throw new BrincoDuplicadoError(brinco, ocorrencias.get(chave) ?? 2);
        const dto = plainToInstance(CreateBufaloDto, dados);
        const erros = await validate(dto);
        if (erros.length) throw new Error(erros.flatMap((e) => Object.values(e.constraints ?? {})).join('; '));
        const linha = { numero: n, dto, brinco, chave };
        if (dto.idPai || dto.idMae || dto.id_pai_semen || dto.id_mae_ovulo) {
          await gravarLote();
          await criarUma(linha);
        } else {
          lote.push(linha);
          chavesNoLote.add(chave);
          if (lote.length === TAMANHO_LOTE_IMPORTACAO) await gravarLote();
        }
      } catch (erro) {
        registrarErro(n, erro);
      }
    }
    await gravarLote();
    resultado.errors.sort((a, b) => a.row - b.row);
    return resultado;
  }

  private async criarIndividual(dto: CreateBufaloDto, brinco: string, propriedadeId: string, user: any) {
    if (
      dto.idGrupo &&
      !(await this.database.db.query.grupo.findFirst({
        columns: { idGrupo: true },
        where: and(eq(grupo.idGrupo, dto.idGrupo), eq(grupo.idPropriedade, propriedadeId), isNull(grupo.deletedAt)),
      }))
    )
      throw new Error('idGrupo não pertence à propriedade.');
    for (const [campo, id] of [
      ['idPai', dto.idPai],
      ['idMae', dto.idMae],
    ] as const) {
      if (
        id &&
        !(await this.database.db.query.bufalo.findFirst({
          columns: { idBufalo: true },
          where: and(eq(bufalo.idBufalo, id), eq(bufalo.idPropriedade, propriedadeId), isNull(bufalo.deletedAt)),
        }))
      )
        throw new Error(`${campo} não pertence à propriedade.`);
    }
    for (const [campo, id] of [
      ['id_pai_semen', dto.id_pai_semen],
      ['id_mae_ovulo', dto.id_mae_ovulo],
    ] as const) {
      if (
        id &&
        !(await this.database.db.query.materialgenetico.findFirst({
          columns: { idMaterial: true },
          where: and(eq(materialgenetico.idMaterial, id), eq(materialgenetico.idPropriedade, propriedadeId), isNull(materialgenetico.deletedAt)),
        }))
      )
        throw new Error(`${campo} não pertence à propriedade.`);
    }
    try {
      await this.animais.create(dto, user);
    } catch (error) {
      if (error instanceof BrincoEmUsoException) throw new BrincoDuplicadoError(brinco);
      throw new Error('Não foi possível cadastrar o búfalo; confira os dados e referências.');
    }
  }

  async exportar(propriedadeId: string, user: any, arquivo: string, sinal?: AbortSignal): Promise<void> {
    await this.autorizar(propriedadeId, user);
    sinal?.throwIfAborted();
    const destino = createWriteStream(arquivo, { flags: 'wx', mode: 0o600, signal: sinal });
    const fechamento = finished(destino);
    // A escrita pode falhar durante uma consulta. O erro é verificado antes de avançar a página.
    void fechamento.catch(() => undefined);
    try {
      const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: destino });
      const sheet = workbook.addWorksheet('Búfalos');
      sheet.addRow([...colunas]).commit();

      await this.database.db.transaction(async (tx) => {
        let cursor: string | undefined;
        for (;;) {
          sinal?.throwIfAborted();
          if (destino.errored) throw destino.errored;
          const animais = await tx.query.bufalo.findMany({
            where: and(eq(bufalo.idPropriedade, propriedadeId), isNull(bufalo.deletedAt),
              cursor ? gt(bufalo.idBufalo, cursor) : undefined),
            orderBy: [asc(bufalo.idBufalo)],
            limit: TAMANHO_PAGINA_EXPORTACAO,
          });
          const registros = await limitarReferenciasRebanho(tx, animais, propriedadeId);
          for (const animal of registros) {
            const registro = animal as Record<string, ExcelJS.CellValue>;
            sheet.addRow(colunas.map((c) => registro[propriedadesBanco[c] ?? c] ?? null)).commit();
          }
          if (animais.length < TAMANHO_PAGINA_EXPORTACAO) break;
          cursor = animais[animais.length - 1].idBufalo;
        }
      }, { isolationLevel: 'repeatable read', accessMode: 'read only' });

      if (destino.errored) throw destino.errored;
      await Promise.all([workbook.commit(), fechamento]);
    } finally {
      destino.destroy();
      await fechamento.catch(() => undefined);
    }
  }
}
