import { AnaliseProducaoModule } from '../producao/analise-producao/analise-producao.module';
import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { DashboardRepositoryDrizzle } from './repositories';
import { DatabaseModule } from '../../core/database/database.module';
import { AuthModule } from '../auth/auth.module';
import { LoggerModule } from '../../core/logger/logger.module';
import { CoreModule } from '../../core/core.module';
import { DashboardPropertyAccessGuard } from './dashboard-property-access.guard';

@Module({
  imports: [AnaliseProducaoModule, DatabaseModule, AuthModule, LoggerModule, CoreModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardRepositoryDrizzle, DashboardPropertyAccessGuard],
  exports: [DashboardService],
})
export class DashboardModule {}
