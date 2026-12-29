import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../../../core/database/database.service';
import { executarComLockAgendamento } from '../../../core/database/lock-agendamento';
import { BufaloRepositoryDrizzle } from './repositories/bufalo.repository.drizzle';
import { BufaloMaturidadeService } from './services/bufalo-maturidade.service';

@Injectable()
export class BufaloScheduler {
  private readonly logger = new Logger(BufaloScheduler.name);

  constructor(
    private readonly bufaloRepo: BufaloRepositoryDrizzle,
    private readonly maturidadeService: BufaloMaturidadeService,
    private readonly database: DatabaseService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async handleMaturityUpdate() {
    try {
      const propriedades = await this.bufaloRepo.listarPropriedadesAtivasParaMaturidade();
      for (const { id } of propriedades) {
        try {
          await executarComLockAgendamento(this.database.getPool(), 'maturidade:' + id, async () => {
            await this.database.executarJobNaPropriedade(id, async () => {
              let cursor: string | undefined;
              let atualizados = 0;
              for (;;) {
                const animais = await this.bufaloRepo.paginaParaMaturidade(id, cursor);
                const ultimo = animais.at(-1);
                if (!ultimo) break;
                atualizados += await this.maturidadeService.atualizarMaturidadeSeNecessario(animais, id);
                cursor = ultimo.idBufalo;
              }
              this.logger.log(`Propriedade ${id} com ${atualizados} animais atualizados.`);
            });
          });
        } catch (error) {
          this.logger.error(`Falha ao atualizar maturidade da propriedade ${id}`, error);
        }
      }
    } catch (error) {
      this.logger.error('Falha ao listar propriedades para atualização de maturidade', error);
    }
  }
}
