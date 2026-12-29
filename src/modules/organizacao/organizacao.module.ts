import { Module } from '@nestjs/common';
import { OrganizacaoController } from './organizacao.controller';

@Module({ controllers: [OrganizacaoController] })
export class OrganizacaoModule {}
