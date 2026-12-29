import { Controller, Get, Body, Patch, Param, Delete, UseGuards, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { UsuarioService } from '../services/usuario.service';
import { FuncionarioService } from '../services/funcionario.service';
import { UpdateUsuarioDto, UpdateCargoDto } from '../dto';
import { SupabaseAuthGuard } from '../../auth/guards/auth.guard';
import { User } from '../../auth/decorators/user.decorator';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, OmitType } from '@nestjs/swagger';

import { ForaDoEscopoOrganizacao } from '../../../core/organizacao/contexto-organizacao';

class VincularFuncionarioDto extends OmitType(UpdateCargoDto, ['idPropriedade'] as const) {}

@ApiTags('Usuários')
@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@Controller('usuarios')
export class UsuarioController {
  constructor(
    private readonly usuarioService: UsuarioService,
    private readonly funcionarioService: FuncionarioService,
  ) {}

  // ==================== USUÁRIO ROUTES ====================

  @Get('me')
  @ForaDoEscopoOrganizacao()
  @ApiOperation({
    summary: 'Retorna o perfil do usuário logado',
    description: 'Busca e retorna o perfil de dados do usuário que está fazendo a requisição.',
  })
  @ApiResponse({ status: 200, description: 'Perfil do usuário retornado com sucesso.' })
  @ApiResponse({ status: 404, description: 'Perfil não encontrado para o usuário autenticado.' })
  findMyProfile(@User('id_usuario') idUsuario: string) {
    return this.usuarioService.findOwnProfile(idUsuario);
  }

  @Get()
  @ApiOperation({
    summary: 'Lista todos os usuários (Admin)',
    description: 'Lista usuários do escopo de propriedades do solicitante. Apenas para proprietários e gerentes.',
  })
  @ApiResponse({ status: 200, description: 'Lista de usuários retornada com sucesso.' })
  @ApiResponse({ status: 403, description: 'Acesso negado.' })
  findAll(@User('sub') authId: string) {
    return this.usuarioService.findAll(authId);
  }

  // ==================== FUNCIONÁRIO ROUTES (Consulta Apenas) ====================

  @Get('funcionarios')
  @ApiOperation({
    summary: 'Listar meus funcionários',
    description: 'Lista todos os funcionários de todas as propriedades do proprietário/gerente logado.',
  })
  @ApiResponse({ status: 200, description: 'Lista de funcionários retornada com sucesso.' })
  listarMeusFuncionarios(@User('sub') authId: string) {
    return this.funcionarioService.listarMeusFuncionarios(authId);
  }

  @Get('funcionarios/propriedade/:idPropriedade')
  @ApiOperation({
    summary: 'Listar funcionários de uma propriedade',
    description: 'Retorna todos os funcionários vinculados a uma propriedade específica.',
  })
  @ApiResponse({ status: 200, description: 'Lista de funcionários da propriedade retornada.' })
  @ApiResponse({ status: 403, description: 'Acesso negado. Você não é proprietário desta propriedade.' })
  listarFuncionariosPorPropriedade(@Param('idPropriedade', ParseUUIDPipe) idPropriedade: string, @User('sub') authId: string) {
    return this.funcionarioService.listarFuncionariosPorPropriedade(idPropriedade, authId);
  }

  @Post('funcionarios/:idUsuario/propriedade/:idPropriedade')
  @ApiOperation({ summary: 'Vincular um membro da organização a uma propriedade' })
  vincularFuncionario(
    @Param('idUsuario', ParseUUIDPipe) idUsuario: string,
    @Param('idPropriedade', ParseUUIDPipe) idPropriedade: string,
    @Body() dto: VincularFuncionarioDto,
    @User('sub') authId: string,
  ) {
    return this.funcionarioService.vincularFuncionario(idUsuario, idPropriedade, dto.cargo, authId);
  }

  @Delete('funcionarios/:idUsuario/propriedade/:idPropriedade')
  @ApiOperation({
    summary: 'Desvincular um funcionário de uma propriedade',
    description: 'Remove o vínculo entre um funcionário e uma propriedade específica.',
  })
  @ApiResponse({ status: 200, description: 'Funcionário desvinculado com sucesso.' })
  desvincularFuncionario(
    @Param('idUsuario', ParseUUIDPipe) idUsuario: string,
    @Param('idPropriedade', ParseUUIDPipe) idPropriedade: string,
    @User('sub') authId: string,
  ) {
    return this.funcionarioService.desvincularFuncionario(idUsuario, idPropriedade, authId);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Buscar usuário por ID (Admin)',
    description: 'Busca um usuário específico por seu ID UUID. Apenas para proprietários e gerentes.',
  })
  @ApiResponse({ status: 200, description: 'Usuário encontrado.' })
  @ApiResponse({ status: 404, description: 'Usuário não encontrado.' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @User('sub') authId: string) {
    return this.usuarioService.findOne(id, authId);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Atualizar o próprio perfil',
    description: 'Atualiza os dados pessoais do titular.',
  })
  @ApiResponse({ status: 200, description: 'Usuário atualizado com sucesso.' })
  @ApiResponse({ status: 404, description: 'Usuário não encontrado.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() updateUsuarioDto: UpdateUsuarioDto, @User('sub') authId: string) {
    return this.usuarioService.update(id, updateUsuarioDto, authId);
  }

  @Patch(':id/cargo')
  @ApiOperation({
    summary: 'Atualizar cargo de funcionário',
    description:
      'Permite alterar o cargo de um funcionário entre GERENTE, FUNCIONARIO e VETERINARIO. Exige idPropriedade. Apenas o proprietário da fazenda pode atribuir ou alterar o cargo de gerente.',
  })
  @ApiResponse({ status: 200, description: 'Cargo atualizado com sucesso.' })
  @ApiResponse({ status: 400, description: 'Cargo inválido.' })
  @ApiResponse({ status: 403, description: 'Acesso negado ou tentativa de alterar cargo de PROPRIETARIO.' })
  @ApiResponse({ status: 404, description: 'Usuário não encontrado.' })
  updateCargo(@Param('id', ParseUUIDPipe) id: string, @Body() updateCargoDto: UpdateCargoDto, @User('sub') authId: string) {
    return this.funcionarioService.atualizarCargo(id, updateCargoDto.idPropriedade, updateCargoDto.cargo, authId);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Desligar funcionário da propriedade',
    description: 'Remove somente o vínculo indicado pelo parâmetro idPropriedade.',
  })
  @ApiResponse({ status: 200, description: 'Funcionário desvinculado com sucesso.' })
  @ApiResponse({ status: 403, description: 'Acesso negado.' })
  remove(@Param('id', ParseUUIDPipe) id: string, @Query('idPropriedade', new ParseUUIDPipe({ optional: true })) idPropriedade: string | undefined, @User('sub') authId: string) {
    return this.funcionarioService.desvincularFuncionario(id, idPropriedade, authId);
  }
}
