import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { and, desc, eq, gte } from 'drizzle-orm';
import { DatabaseService } from '../../../core/database/database.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { materialgenetico } from '../../../database/schema';

import { origemDoMaterialNaPropriedade } from '../../../core/database/vinculos-propriedade';

@Injectable()
export class SyncMaterialGeneticoRepository {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private logRepositoryError(method: string, error: unknown): void {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    this.logger.logError(normalizedError, {
      repository: 'SyncMaterialGeneticoRepository',
      method,
    });
  }

  async findByPropriedade(idPropriedade: string, updatedAt?: string) {
    try {
      const conditions = [eq(materialgenetico.idPropriedade, idPropriedade), origemDoMaterialNaPropriedade(this.databaseService.db)];
      if (updatedAt) {
        conditions.push(gte(materialgenetico.updatedAt, updatedAt));
      }

      return await this.databaseService.db.query.materialgenetico.findMany({
        where: and(...conditions),
        orderBy: [desc(materialgenetico.updatedAt), desc(materialgenetico.createdAt)],
      });
    } catch (error) {
      this.logRepositoryError('findByPropriedade', error);
      throw new InternalServerErrorException('Erro ao buscar material genetico para sincronizacao.');
    }
  }
}
