import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { LoggerService } from 'src/core/logger/logger.service';
import { eq, and, isNull, gte, lt, desc, inArray, sql } from 'drizzle-orm';
import { ciclolactacao, dadoslactacao } from 'src/database/schema';

import { vinculosDaOrdenhaNaPropriedade } from '../../../core/database/vinculos-propriedade';

/**
 * Repository Drizzle para busca de dados de produção.
 * Isola queries do Drizzle da lógica de negócio.
 */
@Injectable()
export class ProducaoRepositoryDrizzle {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
  }

  async titularParaJob(idPropriedade: string): Promise<string | null> {
    const resultado = await this.databaseService.db.execute<{ auth_id: string | null }>(
      sql`SELECT buffs_titular_para_job_queda(${idPropriedade}::uuid) AS auth_id`,
    );
    return resultado.rows[0]?.auth_id ?? null;
  }

  async buscarProducoesRecentes(idPropriedade: string, inicio: string, fim: string) {
    return this.databaseService.db.select({
      idBufala: dadoslactacao.idBufala, idCiclo: dadoslactacao.idCicloLactacao,
      qtOrdenha: dadoslactacao.qtOrdenha, dtOrdenha: dadoslactacao.dtOrdenha,
    }).from(dadoslactacao).innerJoin(ciclolactacao, and(
      eq(ciclolactacao.idCicloLactacao, dadoslactacao.idCicloLactacao),
      eq(ciclolactacao.idBufala, dadoslactacao.idBufala), eq(ciclolactacao.idPropriedade, dadoslactacao.idPropriedade),
      eq(ciclolactacao.status, 'Em Lactação'), isNull(ciclolactacao.deletedAt), isNull(ciclolactacao.dtSecagemReal),
    )).where(and(
      eq(dadoslactacao.idPropriedade, idPropriedade), isNull(dadoslactacao.deletedAt),
      gte(dadoslactacao.dtOrdenha, inicio), lt(dadoslactacao.dtOrdenha, fim),
      gte(dadoslactacao.dtOrdenha, ciclolactacao.dtParto),
    ));
  }

  /**
   * Busca ordenhas recentes de uma búfala específica (dadoslactacao).
   */
  async buscarOrdenhasRecentes(id_bufala: string, diasAtras: number) {
    try {
      const dataLimite = new Date();
      dataLimite.setDate(dataLimite.getDate() - diasAtras);
      const dataLimiteStr = dataLimite.toISOString();

      return await this.databaseService.db.query.dadoslactacao.findMany({
        where: and(eq(dadoslactacao.idBufala, id_bufala), gte(dadoslactacao.dtOrdenha, dataLimiteStr), vinculosDaOrdenhaNaPropriedade(this.databaseService.db), isNull(dadoslactacao.deletedAt)),
        columns: {
          idLact: true,
          dtOrdenha: true,
          qtOrdenha: true,
        },
        limit: 10,
      });
    } catch (error) {
      const normalizedError = this.toError(error);
      this.logger.logError(normalizedError, {
        repository: 'ProducaoRepositoryDrizzle',
        method: 'buscarOrdenhasRecentes',
        id_bufala,
        diasAtras,
      });
      throw new InternalServerErrorException(`Erro ao buscar ordenhas recentes: ${normalizedError.message}`);
    }
  }

  /**
   * Busca ordenhas recentes de múltiplas búfalas em uma única consulta.
   */
  async buscarOrdenhasRecentesBatch(ids_bufalas: string[], diasAtras: number) {
    try {
      if (!ids_bufalas.length) {
        return [];
      }

      const dataLimite = new Date();
      dataLimite.setDate(dataLimite.getDate() - diasAtras);
      const dataLimiteStr = dataLimite.toISOString();

      return await this.databaseService.db.query.dadoslactacao.findMany({
        where: and(inArray(dadoslactacao.idBufala, ids_bufalas), gte(dadoslactacao.dtOrdenha, dataLimiteStr), vinculosDaOrdenhaNaPropriedade(this.databaseService.db), isNull(dadoslactacao.deletedAt)),
        columns: {
          idBufala: true,
          idLact: true,
          dtOrdenha: true,
          qtOrdenha: true,
        },
      });
    } catch (error) {
      const normalizedError = this.toError(error);
      this.logger.logError(normalizedError, {
        repository: 'ProducaoRepositoryDrizzle',
        method: 'buscarOrdenhasRecentesBatch',
        ids_bufalas,
        diasAtras,
      });
      throw new InternalServerErrorException(`Erro ao buscar ordenhas recentes em lote: ${normalizedError.message}`);
    }
  }
}
