import { BadRequestException, Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { LoggerService } from 'src/core/logger/logger.service';
import { eq, and, desc, gte, lte, inArray, count, asc, isNull, sql, type SQL } from 'drizzle-orm';
import { alertaleitura, alertas, bufalo, ciclolactacao, grupo, propriedade } from 'src/database/schema';
import { NichoAlerta, PrioridadeAlerta, type CreateAlertaDto } from '../dto/create-alerta.dto';

import { animalDaPropriedade } from '../../../core/database/vinculos-propriedade';
import { alertaComLeituraDaConta, vistoPelaConta } from './leitura-alerta';
import { alertaRetornoPendente, TIPO_RETORNO_SANITARIO } from './retorno-sanitario';

import { diaDoParto, QuedaProducao, TIPO_QUEDA_PRODUCAO } from '../utils/queda-producao';
import { AlertaConstants } from '../utils/alerta.constants';

type Transacao = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
type AlertaInsert = typeof alertas.$inferInsert;
export type RetornoSanitario = Pick<AlertaInsert, 'dataAlerta' | 'motivo' | 'observacao' | 'localizacao' | 'grupo'>
  & { animalId: string; idEventoOrigem: string };

/**
 * Repository Drizzle para alertas
 * Isola queries do Drizzle da lógica de negócio do AlertasService
 */
@Injectable()
export class AlertaRepositoryDrizzle {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private logRepositoryError(method: string, error: unknown): void {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    this.logger.logError(normalizedError, {
      repository: 'AlertaRepositoryDrizzle',
      method,
    });
  }

  async criarRetornosSanitarios(idPropriedade: string, retornos: RetornoSanitario[]): Promise<number> {
    if (!retornos.length) return 0;
    return this.databaseService.db.transaction(async tx => {
      // O agendamento e a verificação manual compartilham a deduplicação por propriedade.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('alertas:retorno:' || ${idPropriedade}::uuid::text, 0))`);
      const [fazenda] = await tx.select({ id: propriedade.idPropriedade }).from(propriedade)
        .where(and(eq(propriedade.idPropriedade, idPropriedade), isNull(propriedade.deletedAt))).for('share');
      if (!fazenda) return 0;

      const ids = [...new Set(retornos.map(retorno => retorno.animalId))];
      const animais = await tx.select({ id: bufalo.idBufalo }).from(bufalo)
        .where(and(eq(bufalo.idPropriedade, fazenda.id), isNull(bufalo.deletedAt), inArray(bufalo.idBufalo, ids)))
        .orderBy(asc(bufalo.idBufalo)).for('share');
      const animaisDisponiveis = new Set(animais.map(animal => animal.id));

      const pendentes = await tx.select({ idEventoOrigem: alertas.idEventoOrigem, animalId: alertas.animalId }).from(alertas)
        .where(and(alertaRetornoPendente(fazenda.id), inArray(alertas.idEventoOrigem, retornos.map(retorno => retorno.idEventoOrigem))));
      const chave = (retorno: Pick<AlertaInsert, 'idEventoOrigem' | 'animalId'>) =>
        `${retorno.idEventoOrigem}:${retorno.animalId}`;
      const chavesPendentes = new Set(pendentes.map(chave));
      const novos: AlertaInsert[] = [];
      for (const retorno of retornos) {
        const identificador = chave(retorno);
        if (!animaisDisponiveis.has(retorno.animalId) || chavesPendentes.has(identificador)) continue;
        chavesPendentes.add(identificador);
        novos.push({
          ...retorno,
          idPropriedade: fazenda.id,
          tipoEventoOrigem: TIPO_RETORNO_SANITARIO,
          nicho: NichoAlerta.SANITARIO,
          prioridade: PrioridadeAlerta.MEDIA,
        });
      }
      if (!novos.length) return 0;
      const criados = await tx.insert(alertas).values(novos).returning({ id: alertas.idAlerta });
      return criados.length;
    }, { isolationLevel: 'read committed' });
  }

  async criarQuedasProducao(idPropriedade: string, quedas: QuedaProducao[], hoje: string, titularJob?: string): Promise<number> {
    if (!quedas.length) return 0;

    return this.databaseService.db.transaction(async tx => {
      // Serializa cron e verificação manual e libera o bloqueio no commit ou rollback.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('alertas:queda:' || ${idPropriedade}::uuid::text, 0))`);
      const [fazenda] = await tx.select({ nome: propriedade.nome }).from(propriedade)
        .where(and(eq(propriedade.idPropriedade, idPropriedade), isNull(propriedade.deletedAt))).for('share');
      if (!fazenda) return 0;

      if (titularJob) {
        const revisao = await tx.execute<{ auth_id: string | null }>(
          sql`SELECT buffs_titular_para_job_queda(${idPropriedade}::uuid) AS auth_id`,
        );
        if (revisao.rows[0]?.auth_id !== titularJob) return 0;
      }

      const ids = [...new Set(quedas.map(queda => queda.idBufala))];
      const animais = await tx.select({ id: bufalo.idBufalo, nome: bufalo.nome, grupo: grupo.nomeGrupo,
        ciclo: ciclolactacao.idCicloLactacao, parto: sql<string>`to_char(${ciclolactacao.dtParto} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
      }).from(bufalo).innerJoin(ciclolactacao, and(
        eq(ciclolactacao.idBufala, bufalo.idBufalo), eq(ciclolactacao.idPropriedade, bufalo.idPropriedade),
        isNull(ciclolactacao.deletedAt), isNull(ciclolactacao.dtSecagemReal), eq(ciclolactacao.status, 'Em Lactação'),
      )).leftJoin(grupo, and(eq(grupo.idGrupo, bufalo.idGrupo), eq(grupo.idPropriedade, idPropriedade), isNull(grupo.deletedAt)))
        .where(and(eq(bufalo.idPropriedade, idPropriedade), eq(bufalo.sexo, 'F'), eq(bufalo.status, true),
          isNull(bufalo.deletedAt), inArray(bufalo.idBufalo, ids)))
        .orderBy(asc(bufalo.idBufalo), desc(ciclolactacao.dtParto), asc(ciclolactacao.idCicloLactacao))
        .for('share', { of: [bufalo, ciclolactacao] });
      const cicloAtual = new Map<string, typeof animais[number]>();
      for (const animal of animais) {
        if (!cicloAtual.has(animal.id)) cicloAtual.set(animal.id, animal);
      }

      const recentes = await tx.select({ id: alertas.animalId }).from(alertas).where(and(
        eq(alertas.idPropriedade, idPropriedade), inArray(alertas.animalId, ids),
        sql`${alertas.tipoEventoOrigem} = 'QUEDA_PRODUCAO'`,
        sql`coalesce(${alertas.createdAt}, ${alertas.dataAlerta}) > statement_timestamp() - interval '360 hours'`,
      ));
      const emitidos = new Set(recentes.map(alerta => alerta.id));
      const novos: (Omit<AlertaInsert, 'dataAlerta' | 'createdAt' | 'updatedAt'> & {
        dataAlerta: SQL; createdAt: SQL; updatedAt: SQL;
      })[] = [];
      const emitidoEm = sql`statement_timestamp()`;
      for (const queda of quedas) {
        const animal = cicloAtual.get(queda.idBufala);
        if (!animal || emitidos.has(animal.id) ||
            (queda.idCiclo ? queda.idCiclo !== animal.ciclo : diaDoParto(queda, hoje) !== animal.parto)) continue;

        emitidos.add(animal.id);
        novos.push({
          idPropriedade, animalId: animal.id, idEventoOrigem: animal.id, tipoEventoOrigem: TIPO_QUEDA_PRODUCAO,
          grupo: animal.grupo ?? 'Não informado', localizacao: fazenda.nome,
          nicho: NichoAlerta.PRODUCAO, dataAlerta: emitidoEm, createdAt: emitidoEm, updatedAt: emitidoEm,
          prioridade: !queda.podeSerSecagem && queda.percentual >= AlertaConstants.QUEDA_PRODUCAO_CRITICA
            ? PrioridadeAlerta.ALTA : PrioridadeAlerta.MEDIA,
          motivo: `Queda de ${queda.percentual.toFixed(1)}% na produção de leite de ${animal.nome}.`,
          observacao: [
            `Em ${queda.data}, a produção passou de ${queda.antes.toFixed(2)} para ${queda.agora.toFixed(2)} L/dia.`,
            queda.podeSerSecagem ? 'A secagem pode estar se aproximando.' : 'Vale observar o animal.',
            queda.doencaRegistrada ? `Doença registrada em ${queda.doencaRegistrada.data}: ${queda.doencaRegistrada.nome}.` : '',
          ].filter(Boolean).join(' '),
        });
      }

      return novos.length ? (await tx.insert(alertas).values(novos).returning({ id: alertas.idAlerta })).length : 0;
    }, { isolationLevel: 'read committed' });
  }

  private vinculoValido() {
    return animalDaPropriedade(this.databaseService.db, alertas.animalId, alertas.idPropriedade)!;
  }

  /**
   * Cria novo alerta
   * Mapeia snake_case (DTO) para camelCase (schema)
   */
  async create(data: CreateAlertaDto) {
    try {
      const mappedData: Partial<AlertaInsert> = {
        animalId: data.animal_id,
        grupo: data.grupo,
        localizacao: data.localizacao,
        idPropriedade: data.id_propriedade,
        motivo: data.motivo,
        nicho: data.nicho,
        dataAlerta: data.data_alerta,
        prioridade: data.prioridade,
        observacao: data.observacao,
        idEventoOrigem: data.id_evento_origem,
        tipoEventoOrigem: data.tipo_evento_origem,
      };

      const result = await this.databaseService.db.transaction(async tx => {
        const [fazenda] = await tx.select({ id: propriedade.idPropriedade }).from(propriedade)
          .where(and(eq(propriedade.idPropriedade, data.id_propriedade), isNull(propriedade.deletedAt))).for('share');
        if (!fazenda) throw new BadRequestException('Propriedade indisponível para o alerta.');
        if (data.animal_id) {
          const [animal] = await tx.select({ id: bufalo.idBufalo }).from(bufalo)
            .where(and(eq(bufalo.idBufalo, data.animal_id), eq(bufalo.idPropriedade, fazenda.id), isNull(bufalo.deletedAt))).for('share');
          if (!animal) throw new BadRequestException('Animal indisponível para a propriedade do alerta.');
        }

        const [criado] = await tx.insert(alertas).values(mappedData as AlertaInsert).returning();
        if (!data.visto) return { ...criado, visto: false };
        await this.registrarLeitura(tx, criado.idAlerta, true);
        return tx.query.alertas.findFirst({ ...alertaComLeituraDaConta, where: eq(alertas.idAlerta, criado.idAlerta) });
      });

      return { data: result, error: null };
    } catch (error) {
      this.logRepositoryError('create', error);
      return { data: null, error };
    }
  }

  /**
   * Busca alertas existentes por critérios de identificação única
   * Usado para verificação de duplicatas na lógica de idempotência
   */
  async findExisting(tipoEvento: string, idEvento: string, animalId: string | undefined, nicho: string, idPropriedade: string) {
    try {
      const conditions = [eq(alertas.tipoEventoOrigem, tipoEvento), eq(alertas.idEventoOrigem, idEvento), eq(alertas.nicho, nicho), eq(alertas.idPropriedade, idPropriedade), isNull(alertas.deletedAt)];

      if (animalId) {
        conditions.push(eq(alertas.animalId, animalId));
      }

      const result = await this.databaseService.db.query.alertas.findMany({
        where: and(...conditions),
        columns: {
          idAlerta: true,
          visto: true,
          createdAt: true,
        },
        orderBy: [desc(alertas.createdAt)],
      });

      return { data: result, error: null };
    } catch (error) {
      this.logRepositoryError('findExisting', error);
      return { data: [], error };
    }
  }

  /**
   * Busca alerta recorrente na mesma data que não foi visto
   * Usado para evitar duplicatas de alertas recorrentes no mesmo dia
   */
  async findRecorrenteSameDate(tipoEvento: string, idEvento: string, animalId: string | undefined, dataAlerta: string, idPropriedade: string) {
    try {
      const conditions = [
        eq(alertas.tipoEventoOrigem, tipoEvento),
        eq(alertas.idEventoOrigem, idEvento),
        eq(alertas.dataAlerta, dataAlerta),
        eq(alertas.visto, false),
        eq(alertas.idPropriedade, idPropriedade),
        isNull(alertas.deletedAt),
      ];

      if (animalId) {
        conditions.push(eq(alertas.animalId, animalId));
      }

      const result = await this.databaseService.db.query.alertas.findFirst({
        where: and(...conditions),
        columns: {
          idAlerta: true,
        },
      });

      return { data: result ?? null, error: null };
    } catch (error) {
      this.logRepositoryError('findRecorrenteSameDate', error);
      return { data: null, error };
    }
  }

  /**
   * Busca todos os alertas com filtros e paginação
   */
  async findAll(filters: { propriedades: string[]; prioridade?: string; nicho?: string; visto?: boolean; dataInicio?: string; dataFim?: string; limit: number; offset: number }) {
    try {
      const conditions: SQL[] = [inArray(alertas.idPropriedade, filters.propriedades), isNull(alertas.deletedAt), this.vinculoValido()];
      if (filters.prioridade) conditions.push(eq(alertas.prioridade, filters.prioridade));

      if (filters.nicho) {
        conditions.push(eq(alertas.nicho, filters.nicho));
      }

      if (filters.visto !== undefined) {
        conditions.push(eq(vistoPelaConta, filters.visto));
      }

      if (filters.dataInicio) {
        conditions.push(gte(alertas.dataAlerta, filters.dataInicio));
      }

      if (filters.dataFim) {
        conditions.push(lte(alertas.dataAlerta, filters.dataFim));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const result = await this.databaseService.db.query.alertas.findMany({
        ...alertaComLeituraDaConta,
        where: whereClause,
        orderBy: [asc(alertas.dataAlerta), desc(alertas.prioridade)],
        limit: filters.limit,
        offset: filters.offset,
      });

      return { data: result, error: null };
    } catch (error) {
      this.logRepositoryError('findAll', error);
      return { data: [], error };
    }
  }

  /**
   * Conta total de alertas com filtros
   */
  async countAll(filters: { propriedades: string[]; prioridade?: string; nicho?: string; visto?: boolean; dataInicio?: string; dataFim?: string }) {
    try {
      const conditions: SQL[] = [inArray(alertas.idPropriedade, filters.propriedades), isNull(alertas.deletedAt), this.vinculoValido()];
      if (filters.prioridade) conditions.push(eq(alertas.prioridade, filters.prioridade));

      if (filters.nicho) {
        conditions.push(eq(alertas.nicho, filters.nicho));
      }

      if (filters.visto !== undefined) {
        conditions.push(eq(vistoPelaConta, filters.visto));
      }

      if (filters.dataInicio) {
        conditions.push(gte(alertas.dataAlerta, filters.dataInicio));
      }

      if (filters.dataFim) {
        conditions.push(lte(alertas.dataAlerta, filters.dataFim));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const result = await this.databaseService.db.select({ count: count() }).from(alertas).where(whereClause);

      return { count: result[0]?.count ?? 0, error: null };
    } catch (error) {
      this.logRepositoryError('countAll', error);
      return { count: 0, error };
    }
  }

  /**
   * Busca alertas por propriedade com filtros e paginação
   */
  async findByPropriedade(filters: {
    idPropriedade: string;
    visto?: boolean;
    nichos?: string[];
    prioridade?: string;
    limit: number;
    offset: number;
  }) {
    try {
      const conditions = [eq(alertas.idPropriedade, filters.idPropriedade), isNull(alertas.deletedAt), this.vinculoValido()];

      if (filters.visto !== undefined) {
        conditions.push(eq(vistoPelaConta, filters.visto));
      }

      if (filters.nichos && filters.nichos.length > 0) {
        conditions.push(inArray(alertas.nicho, filters.nichos));
      }

      if (filters.prioridade) {
        conditions.push(eq(alertas.prioridade, filters.prioridade));
      }

      const result = await this.databaseService.db.query.alertas.findMany({
        ...alertaComLeituraDaConta,
        where: and(...conditions),
        with: {
          bufalo: {
            columns: {
              nome: true,
              brinco: true,
            },
          },
        },
        orderBy: [asc(alertas.dataAlerta), desc(alertas.prioridade)],
        limit: filters.limit,
        offset: filters.offset,
      });

      return { data: result, error: null };
    } catch (error) {
      this.logRepositoryError('findByPropriedade', error);
      return { data: [], error };
    }
  }

  /**
   * Conta alertas por propriedade com filtros
   */
  async countByPropriedade(filters: { idPropriedade: string; visto?: boolean; nichos?: string[]; prioridade?: string }) {
    try {
      const conditions = [eq(alertas.idPropriedade, filters.idPropriedade), isNull(alertas.deletedAt), this.vinculoValido()];

      if (filters.visto !== undefined) {
        conditions.push(eq(vistoPelaConta, filters.visto));
      }

      if (filters.nichos && filters.nichos.length > 0) {
        conditions.push(inArray(alertas.nicho, filters.nichos));
      }

      if (filters.prioridade) {
        conditions.push(eq(alertas.prioridade, filters.prioridade));
      }

      const result = await this.databaseService.db
        .select({ count: count() })
        .from(alertas)
        .where(and(...conditions));

      return { count: result[0]?.count ?? 0, error: null };
    } catch (error) {
      this.logRepositoryError('countByPropriedade', error);
      return { count: 0, error };
    }
  }

  /**
   * Busca alertas de um animal específico com filtros e paginação
   */
  async findByAnimal(filters: {
    propriedades: string[];
    animalId: string;
    visto?: boolean;
    nichos?: string[];
    prioridade?: string;
    limit: number;
    offset: number;
  }) {
    try {
      const conditions = [eq(alertas.animalId, filters.animalId), inArray(alertas.idPropriedade, filters.propriedades), isNull(alertas.deletedAt), this.vinculoValido()];

      if (filters.visto !== undefined) {
        conditions.push(eq(vistoPelaConta, filters.visto));
      }

      if (filters.nichos && filters.nichos.length > 0) {
        conditions.push(inArray(alertas.nicho, filters.nichos));
      }

      if (filters.prioridade) {
        conditions.push(eq(alertas.prioridade, filters.prioridade));
      }

      const result = await this.databaseService.db.query.alertas.findMany({
        ...alertaComLeituraDaConta,
        where: and(...conditions),
        with: {
          bufalo: {
            columns: {
              nome: true,
              brinco: true,
            },
          },
        },
        orderBy: [asc(alertas.dataAlerta), desc(alertas.prioridade)],
        limit: filters.limit,
        offset: filters.offset,
      });

      return { data: result, error: null };
    } catch (error) {
      this.logRepositoryError('findByAnimal', error);
      return { data: [], error };
    }
  }

  /**
   * Conta alertas de um animal específico com filtros
   */
  async countByAnimal(filters: { propriedades: string[]; animalId: string; visto?: boolean; nichos?: string[]; prioridade?: string }) {
    try {
      const conditions = [eq(alertas.animalId, filters.animalId), inArray(alertas.idPropriedade, filters.propriedades), isNull(alertas.deletedAt), this.vinculoValido()];

      if (filters.visto !== undefined) {
        conditions.push(eq(vistoPelaConta, filters.visto));
      }

      if (filters.nichos && filters.nichos.length > 0) {
        conditions.push(inArray(alertas.nicho, filters.nichos));
      }

      if (filters.prioridade) {
        conditions.push(eq(alertas.prioridade, filters.prioridade));
      }

      const result = await this.databaseService.db
        .select({ count: count() })
        .from(alertas)
        .where(and(...conditions));

      return { count: result[0]?.count ?? 0, error: null };
    } catch (error) {
      this.logRepositoryError('countByAnimal', error);
      return { count: 0, error };
    }
  }

  /**
   * Busca um alerta por ID
   */
  async findOne(idAlerta: string, propriedades?: string[]) {
    try {
      const result = await this.databaseService.db.query.alertas.findFirst({
        ...alertaComLeituraDaConta,
        where: and(eq(alertas.idAlerta, idAlerta), isNull(alertas.deletedAt), this.vinculoValido(),
          propriedades ? inArray(alertas.idPropriedade, propriedades) : undefined),
      });

      if (!result) {
        return { data: null, error: { code: 'PGRST116', message: 'Alerta não encontrado' } };
      }

      return { data: result, error: null };
    } catch (error) {
      this.logRepositoryError('findOne', error);
      return { data: null, error };
    }
  }

  private async registrarLeitura(tx: Transacao, idAlerta: string, visto: boolean): Promise<void> {
    await tx.insert(alertaleitura)
      .values({ idAlerta, idUsuario: sql`buffs_usuario_atual()`, visto })
      .onConflictDoUpdate({
        target: [alertaleitura.idAlerta, alertaleitura.idUsuario],
        set: { visto, atualizadoEm: sql`clock_timestamp()` },
        setWhere: sql`${alertaleitura.visto} IS DISTINCT FROM ${visto}`,
      });
  }

  async setVisto(idAlerta: string, visto: boolean, propriedades: string[]) {
    try {
      const data = await this.databaseService.db.transaction(async tx => {
        const condicoes = and(eq(alertas.idAlerta, idAlerta), isNull(alertas.deletedAt),
          this.vinculoValido(), inArray(alertas.idPropriedade, propriedades));
        const [alerta] = await tx.select({ id: alertas.idAlerta }).from(alertas).where(condicoes).for('share');
        if (!alerta) return null;
        await this.registrarLeitura(tx, alerta.id, visto);
        return tx.query.alertas.findFirst({ ...alertaComLeituraDaConta, where: condicoes });
      });
      if (data) return { data, error: null };
      return { data: null, error: { code: 'PGRST116', message: 'Alerta não encontrado' } };
    } catch (error) {
      const falha = error as { cause?: { code?: string }; code?: string } | null;
      if ((falha?.cause?.code ?? falha?.code) === '42501') {
        return { data: null, error: { code: 'PGRST116', message: 'Alerta não encontrado' } };
      }
      this.logRepositoryError('setVisto', error);
      return { data: null, error };
    }
  }

  /**
   * Atualiza apenas a prioridade de um alerta.
   * Caminho otimizado para uso no consumer de classificação IA.
   */
  async atualizarPrioridade(idAlerta: string, prioridade: string) {
    try {
      const result = await this.databaseService.db
        .update(alertas)
        .set({
          prioridade,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(alertas.idAlerta, idAlerta), isNull(alertas.deletedAt)))
        .returning({
          idAlerta: alertas.idAlerta,
          prioridade: alertas.prioridade,
          dataAlerta: alertas.dataAlerta,
        });

      if (!result || result.length === 0) {
        return { data: null, error: { code: 'PGRST116', message: 'Alerta não encontrado' } };
      }

      return { data: result[0], error: null };
    } catch (error) {
      this.logRepositoryError('atualizarPrioridade', error);
      return { data: null, error };
    }
  }

  /**
   * Remove um alerta
   */
  async remove(idAlerta: string, propriedades: string[]) {
    try {
      const now = new Date().toISOString();
      const [removido] = await this.databaseService.db.update(alertas).set({ deletedAt: now, updatedAt: now })
        .where(and(eq(alertas.idAlerta, idAlerta), isNull(alertas.deletedAt), this.vinculoValido(), inArray(alertas.idPropriedade, propriedades)))
        .returning({ id: alertas.idAlerta });
      if (!removido) return { data: null, error: { code: 'PGRST116', message: 'Alerta não encontrado' } };

      return { data: null, error: null };
    } catch (error) {
      this.logRepositoryError('remove', error);
      return { data: null, error };
    }
  }
}
