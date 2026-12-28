import { Module } from '@nestjs/common';
import { BufaloModule } from '../rebanho/bufalo/bufalo.module';
import { AuthModule } from '../auth/auth.module';
import { BufalosPlanilhaController } from './controllers/bufalos-planilha.controller';
import { BufalosPlanilhaService } from './services/bufalos-planilha.service';
import { DataIngestionValidator } from './validators/data-ingestion.validator';

@Module({
  imports: [BufaloModule, AuthModule],
  controllers: [BufalosPlanilhaController],
  providers: [BufalosPlanilhaService, DataIngestionValidator],
})
export class DataIngestionModule {}
