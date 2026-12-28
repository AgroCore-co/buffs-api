import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { and, desc, eq, gte } from 'drizzle-orm';
import { DatabaseService } from '../../../core/database/database.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { dadoslactacao } from '../../../database/schema';

import { vinculosDaOrdenhaNaPropriedade } from '../../../core/database/vinculos-propriedade';

@Injectable()
export class SyncOrdenhaRepository {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private logRepositoryError(method: string, error: unknown): void {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    this.logger.logError(normalizedError, {
      repository: 'SyncOrdenhaRepository',
      method,
    });
  }

  async findByPropriedade(idPropriedade: string, updatedAt?: string) {
    try {
      const conditions = [eq(dadoslactacao.idPropriedade, idPropriedade), vinculosDaOrdenhaNaPropriedade(this.databaseService.db)];
      if (updatedAt) {
        conditions.push(gte(dadoslactacao.updatedAt, updatedAt));
      }

      return await this.databaseService.db.query.dadoslactacao.findMany({
        where: and(...conditions),
        orderBy: [desc(dadoslactacao.updatedAt), desc(dadoslactacao.createdAt)],
      });
    } catch (error) {
      this.logRepositoryError('findByPropriedade', error);
      throw new InternalServerErrorException('Erro ao buscar ordenhas para sincronizacao.');
    }
  }
}
