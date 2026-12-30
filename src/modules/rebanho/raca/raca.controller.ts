import { Controller, Get, Post, Body, UseGuards, Param, Patch, Delete, ParseUUIDPipe } from '@nestjs/common';
import { RacaService } from './raca.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { CreateRacaDto, UpdateRacaDto } from './dto';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse, ApiParam } from '@nestjs/swagger';
import { ForaDoEscopoOrganizacao } from '../../../core/organizacao/contexto-organizacao';
import { SupabaseAuthGuard } from '../../auth/guards/auth.guard';

@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@ForaDoEscopoOrganizacao()
@ApiTags('Rebanho - Raças')
@Controller('racas')
export class RacaController {
  constructor(
    private readonly racaService: RacaService,
    private readonly logger: LoggerService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Lista todas as raças',
    description: 'Retorna uma lista de todas as raças de búfalos cadastradas no sistema, ordenadas alfabeticamente.',
  })
  @ApiResponse({ status: 200, description: 'Lista de raças retornada com sucesso.' })
  @ApiResponse({ status: 401, description: 'Não autorizado.' })
  findAll() {
    this.logger.logApiRequest('GET', '/racas', undefined, { module: 'RacaController', method: 'findAll' });
    return this.racaService.findAll();
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Busca uma raça específica',
    description: 'Retorna os dados de uma raça específica pelo ID.',
  })
  @ApiParam({ name: 'id', description: 'ID da raça', type: 'string' })
  @ApiResponse({ status: 200, description: 'Raça encontrada com sucesso.' })
  @ApiResponse({ status: 401, description: 'Não autorizado.' })
  @ApiResponse({ status: 404, description: 'Raça não encontrada.' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    this.logger.logApiRequest('GET', `/racas/${id}`, undefined, { module: 'RacaController', method: 'findOne', racaId: id });
    return this.racaService.findOne(id);
  }

  @Post()
  @ApiOperation({
    summary: 'Cria uma nova raça',
    description: 'Cria um novo registro de raça no banco de dados. Retorna a raça completa com o ID gerado.',
  })
  @ApiResponse({ status: 201, description: 'Raça criada com sucesso.' })
  @ApiResponse({ status: 400, description: 'Dados inválidos.' })
  @ApiResponse({ status: 401, description: 'Não autorizado.' })
  create(@Body() createRacaDto: CreateRacaDto) {
    this.logger.logApiRequest('POST', '/racas', undefined, { module: 'RacaController', method: 'create' });
    return this.racaService.create(createRacaDto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Atualiza uma raça',
    description: 'Atualiza os dados de uma raça específica pelo ID.',
  })
  @ApiParam({ name: 'id', description: 'ID da raça', type: 'string' })
  @ApiResponse({ status: 200, description: 'Raça atualizada com sucesso.' })
  @ApiResponse({ status: 400, description: 'Dados inválidos.' })
  @ApiResponse({ status: 401, description: 'Não autorizado.' })
  @ApiResponse({ status: 404, description: 'Raça não encontrada.' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() updateRacaDto: UpdateRacaDto) {
    this.logger.logApiRequest('PATCH', `/racas/${id}`, undefined, { module: 'RacaController', method: 'update', racaId: id });
    return this.racaService.update(id, updateRacaDto);
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Remove uma raça',
    description: 'Remove uma raça específica do sistema pelo ID.',
  })
  @ApiParam({ name: 'id', description: 'ID da raça', type: 'string' })
  @ApiResponse({ status: 200, description: 'Raça removida com sucesso.' })
  @ApiResponse({ status: 401, description: 'Não autorizado.' })
  @ApiResponse({ status: 404, description: 'Raça não encontrada.' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    this.logger.logApiRequest('DELETE', `/racas/${id}`, undefined, { module: 'RacaController', method: 'remove', racaId: id });
    return this.racaService.remove(id);
  }
}
