import { IaClientModule } from '../../../core/ia/ia-client.module';
import { Module } from '@nestjs/common';
import { CacheModule } from '@nestjs/cache-manager';
import { GenealogiaController } from './genealogia.controller';
import { GenealogiaService } from './genealogia.service';
import { GenealogiaIAService } from './genealogia-ia.service';
import { GenealogiaRepositoryDrizzle } from './repositories/genealogia.repository.drizzle';
import { AuthModule } from '../../auth/auth.module';
import { LoggerModule } from '../../../core/logger/logger.module';
import { DatabaseModule } from '../../../core/database/database.module';
import { UsuarioModule } from '../../usuario/usuario.module';

@Module({
  imports: [AuthModule, LoggerModule, DatabaseModule, CacheModule.register(), UsuarioModule, IaClientModule],
  controllers: [GenealogiaController],
  providers: [GenealogiaService, GenealogiaIAService, GenealogiaRepositoryDrizzle],
  exports: [GenealogiaService, GenealogiaIAService, GenealogiaRepositoryDrizzle],
})
export class GenealogiaModule {}
