import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { LoggerService } from 'src/core/logger/logger.service';
import { eq, and, gte, lte, inArray, isNull, isNotNull, notExists, or, sql } from 'drizzle-orm';
import { alertas, bufalo, dadossanitarios, grupo, medicacoes, propriedade } from 'src/database/schema';

import { vinculoSanitarioNaPropriedade } from '../../../core/database/vinculos-propriedade';
import { alertaRetornoPendente } from './retorno-sanitario';

/**
 * Repository Drizzle para busca de dados sanitários.
 * Isola queries do Drizzle da lógica de negócio.
 */
@Injectable()
export class SanitarioRepositoryDrizzle {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
  }

  /**
   * Busca tratamentos com retorno agendado nos próximos X dias.
   */
  async buscarTratamentosComRetorno(
    idPropriedade: string,
    inicio: string,
    fim: string,
    depois?: { dtRetorno: string; idSanit: string },
  ) {
    const db = this.databaseService.db;
    const pendentes = db.select({ id: alertas.idAlerta }).from(alertas).where(and(
      alertaRetornoPendente(idPropriedade),
      eq(alertas.idEventoOrigem, dadossanitarios.idSanit),
      eq(alertas.animalId, dadossanitarios.idBufalo),
    ));
    return db.select({
      idSanit: dadossanitarios.idSanit,
      dtRetorno: dadossanitarios.dtRetorno,
      doenca: dadossanitarios.doenca,
      observacao: dadossanitarios.observacao,
      idBufalo: bufalo.idBufalo,
      grupo: grupo.nomeGrupo,
      localizacao: propriedade.nome,
      medicacao: medicacoes.medicacao,
      tipoTratamento: medicacoes.tipoTratamento,
    }).from(dadossanitarios)
      .innerJoin(bufalo, and(eq(bufalo.idBufalo, dadossanitarios.idBufalo),
        eq(bufalo.idPropriedade, dadossanitarios.idPropriedade), isNull(bufalo.deletedAt)))
      .innerJoin(propriedade, and(eq(propriedade.idPropriedade, dadossanitarios.idPropriedade), isNull(propriedade.deletedAt)))
      .leftJoin(grupo, and(eq(grupo.idGrupo, bufalo.idGrupo), eq(grupo.idPropriedade, dadossanitarios.idPropriedade)))
      .leftJoin(medicacoes, and(eq(medicacoes.idMedicacao, dadossanitarios.idMedicao),
        eq(medicacoes.idPropriedade, dadossanitarios.idPropriedade)))
      .where(and(
        eq(dadossanitarios.idPropriedade, idPropriedade),
        eq(dadossanitarios.necessitaRetorno, true),
        isNull(dadossanitarios.deletedAt),
        gte(dadossanitarios.dtRetorno, inicio),
        lte(dadossanitarios.dtRetorno, fim),
        or(isNull(dadossanitarios.idMedicao), isNotNull(medicacoes.idMedicacao)),
        notExists(pendentes),
        depois
          ? sql`(${dadossanitarios.dtRetorno}, ${dadossanitarios.idSanit}) > (${depois.dtRetorno}::timestamptz, ${depois.idSanit}::uuid)`
          : undefined,
      ))
      .orderBy(dadossanitarios.dtRetorno, dadossanitarios.idSanit)
      .limit(100);
  }

  /**
   * Busca múltiplos tratamentos de um búfalo em período específico.
   */
  async buscarTratamentosRecentes(id_bufalo: string, diasAtras: number) {
    try {
      const dataLimite = new Date();
      dataLimite.setDate(dataLimite.getDate() - diasAtras);
      const dataLimiteStr = dataLimite.toISOString();

      return await this.databaseService.db.query.dadossanitarios.findMany({
        where: and(eq(dadossanitarios.idBufalo, id_bufalo), gte(dadossanitarios.dtAplicacao, dataLimiteStr), vinculoSanitarioNaPropriedade(this.databaseService.db), isNull(dadossanitarios.deletedAt)),
        columns: {
          idSanit: true,
        },
      });
    } catch (error) {
      const normalizedError = this.toError(error);
      this.logger.logError(normalizedError, {
        repository: 'SanitarioRepositoryDrizzle',
        method: 'buscarTratamentosRecentes',
        id_bufalo,
        diasAtras,
      });
      throw new InternalServerErrorException(`Erro ao buscar tratamentos recentes: ${normalizedError.message}`);
    }
  }

  /**
   * Busca tratamentos recentes de múltiplos búfalos em uma única consulta.
   */
  async buscarTratamentosRecentesBatch(ids_bufalos: string[], diasAtras: number) {
    try {
      if (!ids_bufalos.length) {
        return [];
      }

      const dataLimite = new Date();
      dataLimite.setDate(dataLimite.getDate() - diasAtras);
      const dataLimiteStr = dataLimite.toISOString();

      return await this.databaseService.db.query.dadossanitarios.findMany({
        where: and(inArray(dadossanitarios.idBufalo, ids_bufalos), gte(dadossanitarios.dtAplicacao, dataLimiteStr), vinculoSanitarioNaPropriedade(this.databaseService.db), isNull(dadossanitarios.deletedAt)),
        columns: {
          idSanit: true,
          idBufalo: true,
        },
      });
    } catch (error) {
      const normalizedError = this.toError(error);
      this.logger.logError(normalizedError, {
        repository: 'SanitarioRepositoryDrizzle',
        method: 'buscarTratamentosRecentesBatch',
        ids_bufalos,
        diasAtras,
      });
      throw new InternalServerErrorException(`Erro ao buscar tratamentos recentes em lote: ${normalizedError.message}`);
    }
  }

  /**
   * Busca vacinações programadas nos próximos X dias.
   */
  async buscarVacinacoesProgramadas(diasAntecedencia: number, ids_bufalos?: string[]) {
    try {
      const hoje = new Date();
      const dataLimite = new Date();
      dataLimite.setDate(hoje.getDate() + diasAntecedencia);

      const hojeStr = hoje.toISOString();
      const dataLimiteStr = dataLimite.toISOString();

      const medicacoesVacinacao = await this.databaseService.db.query.medicacoes.findMany({
        where: and(eq(medicacoes.tipoTratamento, 'Vacinação'), isNull(medicacoes.deletedAt)),
        columns: {
          idMedicacao: true,
          medicacao: true,
        },
      });

      if (!medicacoesVacinacao.length) {
        return [];
      }

      const idsMedicacoesVacinacao = medicacoesVacinacao.map((medicacao) => medicacao.idMedicacao).filter((id): id is string => Boolean(id));

      if (!idsMedicacoesVacinacao.length) {
        return [];
      }

      const nomeVacinaPorMedicacao = new Map(
        medicacoesVacinacao
          .filter((medicacao) => Boolean(medicacao.idMedicacao))
          .map((medicacao) => [medicacao.idMedicacao as string, medicacao.medicacao ?? null]),
      );

      const conditions: any[] = [
        gte(dadossanitarios.dtAplicacao, hojeStr),
        lte(dadossanitarios.dtAplicacao, dataLimiteStr),
        isNull(dadossanitarios.deletedAt),
        inArray(dadossanitarios.idMedicao, idsMedicacoesVacinacao),
      ];

      if (ids_bufalos) {
        conditions.push(inArray(dadossanitarios.idBufalo, ids_bufalos));
      }

      const vacinacoes = await this.databaseService.db.query.dadossanitarios.findMany({
        where: and(...conditions, vinculoSanitarioNaPropriedade(this.databaseService.db), isNull(dadossanitarios.deletedAt)),
        columns: {
          idSanit: true,
          dtAplicacao: true,
          idBufalo: true,
          doenca: true,
          idMedicao: true,
        },
      });

      return vacinacoes.map((vacinacao) => ({
        ...vacinacao,
        tipoVacina: vacinacao.idMedicao ? (nomeVacinaPorMedicacao.get(vacinacao.idMedicao) ?? null) : null,
      }));
    } catch (error) {
      const normalizedError = this.toError(error);
      this.logger.logError(normalizedError, {
        repository: 'SanitarioRepositoryDrizzle',
        method: 'buscarVacinacoesProgramadas',
        diasAntecedencia,
        ids_bufalos,
      });
      throw new InternalServerErrorException(`Erro ao buscar vacinações programadas: ${normalizedError.message}`);
    }
  }
}
