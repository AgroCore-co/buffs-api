import { IaClientModule } from '../../../core/ia/ia-client.module';
import { Module } from '@nestjs/common';
import { PredicaoProducaoController } from './predicao-producao.controller';
import { PredicaoProducaoService } from './predicao-producao.service';
import { AuthModule } from '../../auth/auth.module';
import { LoggerModule } from '../../../core/logger/logger.module';
import { GenealogiaModule } from '../../reproducao/genealogia/genealogia.module';

/**
 * Módulo responsável pela integração de predição de produção com IA.
 *
 * **Funcionalidades:**
 * - Predição individual de produção de leite
 * - Classificação de potencial produtivo
 * - Comparação com média da propriedade
 */
@Module({
  imports: [AuthModule, LoggerModule, IaClientModule, GenealogiaModule],
  controllers: [PredicaoProducaoController],
  providers: [PredicaoProducaoService],
  exports: [PredicaoProducaoService],
})
export class PredicaoProducaoModule {}
