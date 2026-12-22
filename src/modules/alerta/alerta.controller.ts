/**
 * CONTROLLER REFATORADO - USA DOMAIN SERVICES EM VEZ DO SCHEDULER
 *
 * Endpoint /verificar agora delega para os serviços de domínio diretos.
 * Elimina dependência de métodos específicos do scheduler.
 */

import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  ParseUUIDPipe,
  ParseBoolPipe,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { AlertasService } from './alerta.service';
import { CreateAlertaDto, PrioridadeAlerta, NichoAlerta } from './dto/create-alerta.dto';
import { SupabaseAuthGuard } from '../auth/guards/auth.guard';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiResponse, ApiTags, ApiParam } from '@nestjs/swagger';
import { PaginationDto } from '../../core/dto/pagination.dto';
import { AlertasVerificacaoService } from './services/alertas-verificacao.service';
import { AuthHelperService } from '../../core/services/auth-helper.service';
import { User } from '../auth/decorators/user.decorator';
import { BufaloRepositoryDrizzle } from './repositories/bufalo.repository.drizzle';

@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@ApiTags('Alertas')
@Controller('alertas')
export class AlertasController {
  constructor(
    private readonly alertasService: AlertasService,
    private readonly alertasVerificacaoService: AlertasVerificacaoService,
    private readonly authHelperService: AuthHelperService,
    private readonly bufaloRepository: BufaloRepositoryDrizzle,
  ) {}

  // Este endpoint seria mais para testes ou criação manual,
  // já que a maioria dos alertas será criada pelos serviços.
  @Post()
  @ApiOperation({
    summary: 'Cria um novo alerta com classificação automática de prioridade',
    description: `
      Cria um alerta que pode ser classificado automaticamente usando IA (Gemini).
      
      **Funcionalidades:**
      -  **Classificação automática de prioridade**: Se fornecido texto de ocorrência clínica, a IA analisará e definirá a prioridade (BAIXA, MEDIA, ALTA)
      -  **Criação manual**: Também permite criação manual com prioridade pré-definida
      
      **Classificação IA - Critérios:**
      - **ALTA**: Risco de vida, alto contágio, sintomas graves (ex: animal caído, febre alta, mastite gangrenosa)
      - **MÉDIA**: Requer atenção rápida, pode evoluir (ex: úbere inchado, diarreia persistente, manqueira)
      - **BAIXA**: Problemas localizados, observações de rotina (ex: pequenos arranhões, poucos parasitas)
    `,
  })
  @ApiResponse({
    status: 201,
    description: 'Alerta criado com sucesso. Prioridade pode ter sido classificada automaticamente pela IA.',
  })
  @ApiResponse({
    status: 400,
    description: 'Dados inválidos fornecidos.',
  })
  async create(@Body() createAlertaDto: CreateAlertaDto, @User() user: any) {
    await this.validatePropertyAccess(createAlertaDto.id_propriedade, user);
    if (createAlertaDto.animal_id) {
      const animal = await this.bufaloRepository.buscarBufaloSimples(createAlertaDto.animal_id);
      if (!animal || animal.idPropriedade !== createAlertaDto.id_propriedade) {
        throw new BadRequestException('O animal deve pertencer à propriedade informada.');
      }
    }
    return this.alertasService.create(createAlertaDto);
  }

  @Get()
  @ApiOperation({
    summary: 'Lista alertas com filtros avançados',
    description: `
      Retorna lista de alertas com opções de filtro para facilitar o monitoramento do rebanho.
      
      **Tipos de Alerta disponíveis:**
      - CLINICO: Problemas de saúde individual
      - SANITARIO: Questões sanitárias do rebanho
      - REPRODUCAO: Alertas reprodutivos
      - MANEJO: Alertas de manejo geral
      - PRODUCAO: Alertas de produção de leite
    `,
  })
  @ApiQuery({
    name: 'tipo',
    required: false,
    description: 'Filtra pelo tipo do alerta (CLINICO, SANITARIO, REPRODUCAO, MANEJO, PRODUCAO)',
    enum: NichoAlerta,
  })
  @ApiQuery({
    name: 'prioridade',
    required: false,
    description: 'Filtra pela prioridade do alerta (classificada pela IA ou manual)',
    enum: PrioridadeAlerta,
  })
  @ApiQuery({
    name: 'antecedencia',
    required: false,
    description: 'Filtra alertas que ocorrerão nos próximos X dias',
    type: Number,
    example: 7,
  })
  @ApiQuery({
    name: 'incluirVistos',
    required: false,
    description: 'Se true, inclui alertas já visualizados pelo usuário',
    type: Boolean,
    example: false,
  })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Número da página (padrão: 1)' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Itens por página (padrão: 10)' })
  @ApiResponse({
    status: 200,
    description: 'Lista de alertas retornada com paginação. Prioridades podem ter sido classificadas pela IA Gemini.',
  })
  async findAll(
    @Query('tipo') tipo?: string,
    @Query('prioridade') prioridade?: PrioridadeAlerta,
    @Query('antecedencia') antecendencia?: number,
    @Query('incluirVistos', new ParseBoolPipe({ optional: true })) incluirVistos?: boolean,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @User() user?: any,
  ) {
    const paginationDto: PaginationDto = { page, limit };
    return this.alertasService.findAll(tipo, antecendencia, incluirVistos, paginationDto, await this.getUserProperties(user), prioridade);
  }

  @Get('propriedade/:id_propriedade')
  @ApiOperation({
    summary: 'Lista alertas por propriedade com filtros opcionais',
    description: `
      Retorna alertas de uma propriedade específica com suporte a filtros avançados.
      
      **Filtros disponíveis:**
      - **nichos**: Filtra por um ou mais nichos específicos (CLINICO, SANITARIO, REPRODUCAO, MANEJO, PRODUCAO)
      - **incluirVistos**: Inclui ou exclui alertas já visualizados
      - **prioridade**: Filtra por nível de prioridade (BAIXA, MEDIA, ALTA)
      - **paginação**: Controle de página e limite de resultados
      
      **Diferença do endpoint de verificação:**
      - Este endpoint apenas LISTA alertas existentes (sem reprocessamento)
      - Use POST /alertas/verificar para criar novos alertas baseados em dados atuais
    `,
  })
  @ApiParam({ name: 'id_propriedade', description: 'ID da propriedade', type: 'string' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Número da página (padrão: 1)' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Itens por página (padrão: 10)' })
  @ApiQuery({
    name: 'incluirVistos',
    required: false,
    description: 'Se true, inclui alertas já visualizados',
    type: Boolean,
    example: false,
  })
  @ApiQuery({
    name: 'nichos',
    required: false,
    description: 'Filtra por nichos específicos. Pode enviar múltiplos valores.',
    enum: NichoAlerta,
    isArray: true,
    example: ['REPRODUCAO', 'SANITARIO'],
  })
  @ApiQuery({
    name: 'prioridade',
    required: false,
    description: 'Filtra por prioridade específica',
    enum: PrioridadeAlerta,
    example: 'ALTA',
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de alertas da propriedade retornada com sucesso.',
  })
  async findByPropriedade(
    @Param('id_propriedade', ParseUUIDPipe) id_propriedade: string,
    @User() user: any,
    @Query('incluirVistos', new ParseBoolPipe({ optional: true })) incluirVistos?: boolean,
    @Query('nichos') nichos?: string | string[],
    @Query('prioridade') prioridade?: PrioridadeAlerta,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    await this.validatePropertyAccess(id_propriedade, user);

    const paginationDto: PaginationDto = { page, limit };

    // Normaliza nichos para array
    const nichosArray = this.normalizarNichos(nichos);

    return this.alertasService.findByPropriedade(id_propriedade, incluirVistos, paginationDto, nichosArray, prioridade);
  }

  @Get('animal/:id_bufalo')
  @ApiOperation({
    summary: 'Lista alertas de um búfalo específico',
    description: `
      Retorna alertas de um animal (búfalo) específico com suporte a filtros avançados e paginação real.
      
      **Uso principal:** aba Eventos do prontuário do animal.
      
      **Filtros disponíveis:**
      - **nichos**: Filtra por um ou mais nichos (CLINICO, SANITARIO, REPRODUCAO, MANEJO, PRODUCAO)
      - **incluirVistos**: Inclui ou exclui alertas já visualizados
      - **prioridade**: Filtra por nível de prioridade (BAIXA, MEDIA, ALTA)
      - **paginação**: Controle real de página e limite — \`meta.total\` reflete somente os alertas do animal
      
      **Response inclui join \`bufalo: { nome, brinco }\`** igual ao endpoint por propriedade.
    `,
  })
  @ApiParam({ name: 'id_bufalo', description: 'UUID do búfalo', type: 'string' })
  @ApiQuery({ name: 'page', required: false, type: Number, description: 'Número da página (padrão: 1)' })
  @ApiQuery({ name: 'limit', required: false, type: Number, description: 'Itens por página (padrão: 10)' })
  @ApiQuery({
    name: 'incluirVistos',
    required: false,
    description: 'Se true, inclui alertas já visualizados',
    type: Boolean,
    example: false,
  })
  @ApiQuery({
    name: 'nichos',
    required: false,
    description: 'Filtra por nichos específicos. Pode enviar múltiplos valores.',
    enum: NichoAlerta,
    isArray: true,
    example: ['CLINICO', 'SANITARIO'],
  })
  @ApiQuery({
    name: 'prioridade',
    required: false,
    description: 'Filtra por prioridade específica',
    enum: PrioridadeAlerta,
    example: 'ALTA',
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de alertas do animal retornada com sucesso, com paginação e join bufalo.',
  })
  async findByAnimal(
    @Param('id_bufalo', ParseUUIDPipe) id_bufalo: string,
    @Query('incluirVistos', new ParseBoolPipe({ optional: true })) incluirVistos?: boolean,
    @Query('nichos') nichos?: string | string[],
    @Query('prioridade') prioridade?: PrioridadeAlerta,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @User() user?: any,
  ) {
    const paginationDto: PaginationDto = { page, limit };
    const nichosArray = this.normalizarNichos(nichos);
    return this.alertasService.findByAnimal(id_bufalo, incluirVistos, paginationDto, nichosArray, prioridade, await this.getUserProperties(user));
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Busca alerta específico com detalhes completos',
    description: 'Retorna informações detalhadas de um alerta, incluindo se a prioridade foi classificada por IA.',
  })
  @ApiParam({ name: 'id', description: 'ID único do alerta', type: String })
  @ApiResponse({
    status: 200,
    description: 'Alerta encontrado com todos os detalhes.',
  })
  @ApiResponse({
    status: 404,
    description: 'Alerta não encontrado.',
  })
  async findOne(@Param('id', ParseUUIDPipe) id: string, @User() user: any) {
    return this.validateAlertAccess(id, user);
  }

  @Patch(':id/visto')
  @ApiOperation({
    summary: 'Gerencia status de visualização do alerta',
    description: `
      Marca um alerta como visto ou não visto para controle do usuário.
      
      **Funcionalidade:**
      - Permite rastreamento de quais alertas já foram verificados
      - Útil para filtrar apenas alertas pendentes de atenção
      - Não afeta a prioridade ou outros dados do alerta
    `,
  })
  @ApiParam({ name: 'id', description: 'ID único do alerta', type: String })
  @ApiQuery({
    name: 'status',
    type: Boolean,
    description: 'true = marcar como visto, false = marcar como não visto',
    example: true,
  })
  @ApiResponse({
    status: 200,
    description: 'Status de visualização atualizado com sucesso.',
  })
  @ApiResponse({
    status: 404,
    description: 'Alerta não encontrado.',
  })
  async setVisto(@Param('id', ParseUUIDPipe) id: string, @Query('status', ParseBoolPipe) status: boolean, @User() user: any) {
    await this.validateAlertAccess(id, user);
    return this.alertasService.setVisto(id, status);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove alerta do sistema',
    description: 'Remove logicamente um alerta e disponibiliza a exclusão para sincronização.',
  })
  @ApiParam({ name: 'id', description: 'ID único do alerta a ser deletado', type: String })
  @ApiResponse({
    status: 204,
    description: 'Alerta removido com sucesso.',
  })
  @ApiResponse({
    status: 404,
    description: 'Alerta não encontrado.',
  })
  async remove(@Param('id', ParseUUIDPipe) id: string, @User() user: any) {
    await this.validateAlertAccess(id, user);
    return this.alertasService.remove(id);
  }

  @Post('verificar/:id_propriedade')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verifica e cria alertas pendentes para uma propriedade específica',
    description: `
      Executa verificação manual de alertas para uma propriedade, processando dados históricos e atuais.
      
      **Funcionalidade:**
      -  **Verificação sob demanda**: Processa dados da propriedade sem esperar os schedulers diários
      -  **Filtro por nicho**: Permite verificar apenas nichos específicos (CLINICO, SANITARIO, REPRODUCAO, MANEJO, PRODUCAO)
      -  **Processamento de dados históricos**: Ideal para processar dados anteriores à implementação do sistema de alertas
      - ⚡ **Performance otimizada**: Processa apenas uma propriedade por vez para evitar sobrecarga
      
      **Nichos Disponíveis:**
      - **CLINICO**: Sinais clínicos precoces (múltiplos tratamentos, ganho de peso insuficiente)
      - **SANITARIO**: Tratamentos com retorno próximo e vacinações programadas
      - **REPRODUCAO**: Nascimentos previstos, coberturas sem diagnóstico, fêmeas vazias
      - **MANEJO**: Secagem de búfalas gestantes
      - **PRODUCAO**: Queda significativa na produção de leite
      
      **Diferença: GET /propriedade/:id vs POST /verificar/:id**
      
      | Endpoint                         | Ação                              | Quando Usar                              |
      |----------------------------------|-----------------------------------|------------------------------------------|
      | GET /alertas/propriedade/:id     | LISTA alertas existentes          | Dashboard, visualização normal           |
      | POST /alertas/verificar/:id      | PROCESSA dados e CRIA alertas     | Botão "Verificar Alertas", importação    |
    `,
  })
  @ApiParam({
    name: 'id_propriedade',
    description: 'ID da propriedade para verificação de alertas',
    type: 'string',
  })
  @ApiQuery({
    name: 'nichos',
    required: false,
    description: 'Nichos específicos para verificar. Se omitido, verifica todos os nichos.',
    enum: NichoAlerta,
    isArray: true,
    example: ['REPRODUCAO', 'SANITARIO'],
  })
  @ApiResponse({
    status: 200,
    description: 'Verificação concluída com sucesso. Retorna detalhes dos alertas criados por nicho.',
    schema: {
      example: {
        success: true,
        message: 'Verificação de alertas concluída',
        propriedade: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
        nichos_verificados: ['SANITARIO', 'REPRODUCAO', 'PRODUCAO'],
        alertas_criados: 7,
        detalhes: {
          SANITARIO: {
            tratamentos: 2,
            vacinacoes: 1,
          },
          REPRODUCAO: {
            nascimentos: 1,
            coberturas_sem_diagnostico: 0,
            femeas_vazias: 1,
          },
          PRODUCAO: {
            queda_producao: 2,
          },
        },
      },
    },
  })
  async verificarAlertas(
    @Param('id_propriedade', ParseUUIDPipe) id_propriedade: string,
    @User() user: any,
    @Query('nichos') nichos?: string | string[],
  ) {
    await this.validatePropertyAccess(id_propriedade, user);
    return this.alertasVerificacaoService.verificarPorPropriedade(id_propriedade, nichos);
  }

  private async validatePropertyAccess(id_propriedade: string, user: any): Promise<void> {
    const userId = await this.authHelperService.getUserId(user);
    await this.authHelperService.validatePropriedadeAccess(userId, id_propriedade);
  }

  private async getUserProperties(user: any): Promise<string[]> {
    const userId = await this.authHelperService.getUserId(user);
    return this.authHelperService.getUserPropriedades(userId);
  }

  private async validateAlertAccess(id: string, user: any) {
    const alerta = await this.alertasService.findOne(id);
    const propriedadeId = alerta.idPropriedade;
    if (!propriedadeId) throw new NotFoundException('Alerta não encontrado.');
    await this.validatePropertyAccess(propriedadeId, user);
    return alerta;
  }

  private normalizarNichos(nichos?: string | string[]): NichoAlerta[] | undefined {
    if (!nichos) {
      return undefined;
    }

    const valores = (Array.isArray(nichos) ? nichos : [nichos])
      .flatMap((valor) => String(valor).split(','))
      .map((valor) => valor.trim().toUpperCase())
      .filter(Boolean);

    if (!valores.length) {
      return undefined;
    }

    const nichosValidos = new Set(Object.values(NichoAlerta));
    const invalidos = valores.filter((valor) => !nichosValidos.has(valor as NichoAlerta));

    if (invalidos.length > 0) {
      throw new BadRequestException(`Nicho(s) inválido(s): ${invalidos.join(', ')}`);
    }

    return Array.from(new Set(valores)) as NichoAlerta[];
  }
}
