import { IaClientModule } from '../../../core/ia/ia-client.module';
import { Module } from '@nestjs/common';
import { SimulacaoService } from './simulacao.service';
import { SimulacaoController } from './simulacao.controller';
import { BufaloModule } from '../../rebanho/bufalo/bufalo.module';
import { AuthModule } from '../../auth/auth.module';
import { LoggerModule } from '../../../core/logger/logger.module';
import { GenealogiaModule } from '../genealogia/genealogia.module';

@Module({
  imports: [
    BufaloModule,
    IaClientModule,
    AuthModule,
    LoggerModule,
    GenealogiaModule,
  ],
  controllers: [SimulacaoController],
  providers: [SimulacaoService],
})
export class SimulacaoModule {}
