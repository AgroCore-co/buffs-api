import { MODULE_METADATA } from '@nestjs/common/constants';
import { DataIngestionModule } from './data-ingestion.module';
import { BufalosPlanilhaController } from './controllers/bufalos-planilha.controller';
import { DataIngestionValidator } from './validators/data-ingestion.validator';
import { BufalosPlanilhaService } from './services/bufalos-planilha.service';

describe('Rotas ativas do módulo de planilhas', () => {
  it('registra somente as planilhas de búfalos e dispensa os providers do ETL legado', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, DataIngestionModule)).toEqual([BufalosPlanilhaController]);
    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, DataIngestionModule)).toEqual([BufalosPlanilhaService, DataIngestionValidator]);
  });
});
