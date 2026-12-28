import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { LoggerService } from 'src/core/logger/logger.service';
import { eq, and, isNull, gte, desc, inArray } from 'drizzle-orm';
import { dadoslactacao } from 'src/database/schema';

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

  /**
   * Busca produções de leite dos últimos X dias (dadoslactacao).
   */
  async buscarProducoesRecentes(diasAtras: number, id_propriedade?: string) {
    try {
      const dataLimite = new Date();
      dataLimite.setDate(dataLimite.getDate() - diasAtras);
      const dataLimiteStr = dataLimite.toISOString();

      const conditions: any[] = [gte(dadoslactacao.dtOrdenha, dataLimiteStr)];

      if (id_propriedade) {
        conditions.push(eq(dadoslactacao.idPropriedade, id_propriedade));
      }

      return await this.databaseService.db.query.dadoslactacao.findMany({
        where: and(...conditions, vinculosDaOrdenhaNaPropriedade(this.databaseService.db), isNull(dadoslactacao.deletedAt)),
        columns: {
          idBufala: true,
          qtOrdenha: true,
          dtOrdenha: true,
        },
        orderBy: [desc(dadoslactacao.dtOrdenha)],
      });
    } catch (error) {
      const normalizedError = this.toError(error);
      this.logger.logError(normalizedError, {
        repository: 'ProducaoRepositoryDrizzle',
        method: 'buscarProducoesRecentes',
        diasAtras,
        id_propriedade,
      });
      throw new InternalServerErrorException(`Erro ao buscar produções recentes: ${normalizedError.message}`);
    }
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
