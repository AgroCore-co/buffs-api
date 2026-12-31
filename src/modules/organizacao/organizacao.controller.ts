import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SupabaseAuthGuard } from '../auth/guards/auth.guard';
import { User } from '../auth/decorators/user.decorator';
import { Cargo, CARGOS_FUNCIONARIO, type CargoFuncionario } from '../usuario/enums/cargo.enum';
import { contextoOrganizacao, ForaDoEscopoOrganizacao } from '../../core/organizacao/contexto-organizacao';
import { CARGOS_ORGANIZACAO, OrganizacaoRepository, type CargoOrganizacao } from '../../core/organizacao/organizacao.repository';
import { ConsultarAuditoriaDto } from './consultar-auditoria.dto';
import { ConsultarConvitesEmitidosDto } from './consultar-convites-emitidos.dto';
import { ConsultarMembrosDto } from './consultar-membros.dto';

class CriarOrganizacaoDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  nome: string;
}

class PropriedadeConvidadaDto {
  @IsUUID()
  idPropriedade: string;

  @IsIn(CARGOS_FUNCIONARIO)
  cargo: CargoFuncionario;
}

class EmitirConviteDto {
  @IsUUID()
  idUsuario: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => PropriedadeConvidadaDto)
  propriedades: PropriedadeConvidadaDto[];
}

class AlterarCargoMembroDto {
  @IsIn(CARGOS_ORGANIZACAO)
  cargo: CargoOrganizacao;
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
  criar(@User('cargo') cargo: Cargo, @Body() dto: CriarOrganizacaoDto) {
    if (cargo !== Cargo.PROPRIETARIO) throw new ForbiddenException('A criação de organizações é reservada a contas de proprietário.');
    return this.organizacoes.criar(dto.nome);
  }

  @Post('convites')
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  emitirConvite(@Body() dto: EmitirConviteDto) {
    this.organizacaoAtual();
    return this.organizacoes.emitirConvite(dto.idUsuario, dto.propriedades);
  }

  @Get('convites')
  @ForaDoEscopoOrganizacao()
  listarConvites() {
    return this.organizacoes.listarConvites();
  }

  @Get('convites/emitidos')
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  listarConvitesEmitidos(@Query() consulta: ConsultarConvitesEmitidosDto) {
    this.organizacaoAtual();
    return this.organizacoes.listarConvitesEmitidos(consulta);
  }

  @Delete('convites/:idConvite')
  @HttpCode(204)
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  cancelarConvite(@Param('idConvite', ParseUUIDPipe) idConvite: string) {
    this.organizacaoAtual();
    return this.organizacoes.cancelarConvite(idConvite);
  }

  @Post('convites/:idConvite/aceitar')
  @ForaDoEscopoOrganizacao()
  @HttpCode(200)
  aceitarConvite(@Param('idConvite', ParseUUIDPipe) idConvite: string) {
    return this.organizacoes.aceitarConvite(idConvite);
  }

  @Get('membros')
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  listarMembros(@Query() consulta: ConsultarMembrosDto) {
    this.organizacaoAtual();
    return this.organizacoes.listarMembros(consulta);
  }

  @Get('auditoria')
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  listarAuditoria(@Query() consulta: ConsultarAuditoriaDto) {
    return this.organizacoes.listarAuditoria(this.organizacaoAtual(), consulta);
  }

  @Patch('membros/:idUsuario/cargo')
  @HttpCode(204)
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  async alterarCargoMembro(@Param('idUsuario', ParseUUIDPipe) membro: string, @Body() dto: AlterarCargoMembroDto) {
    this.organizacaoAtual();
    await this.organizacoes.alterarCargoMembro(membro, dto.cargo);
  }

  @Delete('membros/me')
  @HttpCode(204)
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  async sairDaOrganizacao() {
    this.organizacaoAtual();
    await this.organizacoes.sairDaOrganizacao();
  }

  @Delete('membros/:idUsuario')
  @HttpCode(204)
  @ApiHeader({ name: 'X-Organizacao-Id', required: false })
  async removerMembro(@Param('idUsuario', ParseUUIDPipe) membro: string) {
    this.organizacaoAtual();
    await this.organizacoes.removerMembro(membro);
  }

  private organizacaoAtual() {
    const ativa = contextoOrganizacao.getStore()?.idOrganizacao;
    if (!ativa) throw new ForbiddenException('Nenhuma organização disponível.');
    return ativa;
  }
}
