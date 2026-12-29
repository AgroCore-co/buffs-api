import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { SupabaseAuthGuard } from '../auth/guards/auth.guard';
import { User } from '../auth/decorators/user.decorator';
import { Cargo } from '../usuario/enums/cargo.enum';
import { contextoOrganizacao, ForaDoEscopoOrganizacao } from '../../core/organizacao/contexto-organizacao';
import { OrganizacaoRepository } from '../../core/organizacao/organizacao.repository';

class CriarOrganizacaoDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  nome: string;
}

@ApiTags('Organizações')
@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@Controller('organizacoes')
export class OrganizacaoController {
  constructor(private readonly organizacoes: OrganizacaoRepository) {}

  @Get()
  @ForaDoEscopoOrganizacao()
  listar(@User('id_usuario') idUsuario: string) {
    return this.organizacoes.listarDoUsuario(idUsuario);
  }

  @Post()
  @ForaDoEscopoOrganizacao()
  criar(@User('id_usuario') idUsuario: string, @User('cargo') cargo: Cargo, @Body() dto: CriarOrganizacaoDto) {
    if (cargo !== Cargo.PROPRIETARIO) throw new ForbiddenException('A criação de organizações é reservada a contas de proprietário.');
    return this.organizacoes.criar(idUsuario, dto.nome);
  }

  @Get('membros')
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  listarMembros(@User('id_usuario') idUsuario: string) {
    return this.organizacoes.listarMembros(this.organizacaoAtual(), idUsuario);
  }

  @Delete('membros/:idUsuario')
  @HttpCode(204)
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  async removerMembro(@User('id_usuario') solicitante: string, @Param('idUsuario', ParseUUIDPipe) membro: string) {
    await this.organizacoes.removerMembro(this.organizacaoAtual(), solicitante, membro);
  }

  private organizacaoAtual() {
    const ativa = contextoOrganizacao.getStore()?.idOrganizacao;
    if (!ativa) throw new ForbiddenException('Nenhuma organização disponível.');
    return ativa;
  }
}
