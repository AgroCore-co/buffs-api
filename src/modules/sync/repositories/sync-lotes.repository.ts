import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { and, desc, eq, gte } from 'drizzle-orm';
import { DatabaseService } from '../../../core/database/database.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { lote } from '../../../database/schema';

@Injectable()
export class SyncLotesRepository {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private logRepositoryError(method: string, error: unknown): void {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    this.logger.logError(normalizedError, {
      repository: 'SyncLotesRepository',
      method,
    });
  }

  private parseGeoMapa(loteItem: any): any {
    if (loteItem?.geoMapa && typeof loteItem.geoMapa === 'string') {
      try {
        loteItem.geoMapa = JSON.parse(loteItem.geoMapa);
      } catch (error) {
        this.logger.warn(`Formato geo_mapa nao e JSON valido para lote ${loteItem.idLote}`);
      }
    }
    return loteItem;
  }

  async findByPropriedade(idPropriedade: string, updatedAt?: string) {
    try {
      const conditions = [eq(lote.idPropriedade, idPropriedade)];
      if (updatedAt) {
        conditions.push(gte(lote.updatedAt, updatedAt));
      }

      const lotes = await this.databaseService.db.query.lote.findMany({
        where: and(...conditions),
        with: {
          grupo: {
            columns: {
              idGrupo: true,
              nomeGrupo: true,
              color: true,
              idPropriedade: true,
            },
          },
        },
        orderBy: [desc(lote.updatedAt), desc(lote.createdAt)],
      });

      return lotes.map(loteItem => {
        const { grupo, ...registro } = loteItem;
        if (Array.isArray(grupo) || grupo?.idPropriedade !== idPropriedade) return this.parseGeoMapa({ ...registro, idGrupo: null, grupo: null });
        const { idPropriedade: _, ...grupoLocal } = grupo;
        return this.parseGeoMapa({ ...registro, grupo: grupoLocal });
      });
    } catch (error) {
      this.logRepositoryError('findByPropriedade', error);
      throw new InternalServerErrorException('Erro ao buscar lotes para sincronizacao.');
    }
  }
}
