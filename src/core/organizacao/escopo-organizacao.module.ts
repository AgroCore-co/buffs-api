import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DatabaseModule } from '../database/database.module';
import { ContextoOrganizacaoInterceptor } from './contexto-organizacao.interceptor';
import { EscopoOrganizacaoService } from './escopo-organizacao.service';
import { OrganizacaoRepository } from './organizacao.repository';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [
    OrganizacaoRepository,
    EscopoOrganizacaoService,
    { provide: APP_INTERCEPTOR, useClass: ContextoOrganizacaoInterceptor },
  ],
  exports: [OrganizacaoRepository, EscopoOrganizacaoService],
})
export class EscopoOrganizacaoModule {}
