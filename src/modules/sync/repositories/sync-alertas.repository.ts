import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../../../core/database/database.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { alertaleitura, alertas } from '../../../database/schema';
import { alertaComLeituraDaConta } from '../../alerta/repositories/leitura-alerta';

import { animalDaPropriedade } from '../../../core/database/vinculos-propriedade';

@Injectable()
export class SyncAlertasRepository {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  private logRepositoryError(method: string, error: unknown): void {
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    this.logger.logError(normalizedError, {
      repository: 'SyncAlertasRepository',
      method,
    });
  }

  async findByPropriedade(idPropriedade: string, updatedAt?: string) {
    try {
      const conditions = [eq(alertas.idPropriedade, idPropriedade), animalDaPropriedade(this.databaseService.db, alertas.animalId, idPropriedade)];
      if (updatedAt) {
        conditions.push(sql`${alertas.idAlerta} IN (
          SELECT a.id_alerta FROM ${alertas} a
          WHERE a.id_propriedade = ${idPropriedade} AND a.updated_at >= ${updatedAt}::timestamptz
          UNION ALL
          SELECT l.id_alerta FROM ${alertaleitura} l JOIN ${alertas} a USING (id_alerta)
          WHERE a.id_propriedade = ${idPropriedade} AND l.id_usuario = buffs_usuario_atual()
            AND l.atualizado_em >= ${updatedAt}::timestamptz
        )`);
      }

      return await this.databaseService.db.query.alertas.findMany({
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
        orderBy: [desc(alertaComLeituraDaConta.extras.updatedAt.sql), desc(alertas.dataAlerta)],
      });
    } catch (error) {
      this.logRepositoryError('findByPropriedade', error);
      throw new InternalServerErrorException('Erro ao buscar alertas para sincronizacao.');
    }
  }
}
