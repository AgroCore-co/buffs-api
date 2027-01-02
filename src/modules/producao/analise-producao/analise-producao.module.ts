import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../../core/database/database.module';
import { IaClientModule } from '../../../core/ia/ia-client.module';
import { AuthModule } from '../../auth/auth.module';
import { AnaliseProducaoController } from './analise-producao.controller';
import { AnaliseProducaoService } from './analise-producao.service';

@Module({
  imports: [AuthModule, DatabaseModule, IaClientModule],
  controllers: [AnaliseProducaoController],
  providers: [AnaliseProducaoService],
  exports: [AnaliseProducaoService],
})
export class AnaliseProducaoModule {}
