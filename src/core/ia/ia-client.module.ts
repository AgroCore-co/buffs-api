import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../database/database.module';
import { IaClient } from './ia-client';

@Module({
  imports: [HttpModule, ConfigModule, DatabaseModule],
  providers: [IaClient],
  exports: [IaClient],
})
export class IaClientModule {}
