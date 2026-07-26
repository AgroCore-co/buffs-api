import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../../auth/guards/auth.guard';
import { User } from '../../../auth/decorators/user.decorator';
import { ResumoReprodutivoService } from '../services/resumo-reprodutivo.service';
import { ResumoReprodutivoFemeaDto, ResumoReprodutivoMachoDto } from '../dto/resumo-reprodutivo.dto';

/**
 * Controller responsável pelo resumo reprodutivo consolidado por búfalo.
 *
 * Exposição: GET /reproducao/bufalo/:id/resumo
 *
 * Adapta automaticamente a resposta conforme o sexo do animal:
 * - Fêmea (F): status, ciclo ativo, IEP médio, histórico de coberturas
 * - Macho (M): indicadores IVR, TCA bayesiana, histórico de utilização reprodutiva
 */
@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@ApiTags('Reprodução - Resumo por Animal')
@Controller('reproducao/bufalo')
export class ResumoReprodutivoController {
  constructor(private readonly resumoService: ResumoReprodutivoService) {}

  @Get(':id/resumo')
  @ApiOperation({
    summary: 'Resumo reprodutivo consolidado do búfalo',
    description: `Retorna um painel reprodutivo completo do búfalo, adaptado automaticamente pelo sexo do animal.

**Para fêmeas (sexo = 'F'):**
- Status reprodutivo atual (via IAR — Índice de Aptidão Reprodutiva)
- Situação atual: Vazia | Coberta | Prenha | Em Lactação | Período Pós-Parto | Aguardando Diagnóstico
- Ciclo de lactação ativo com dias em lactação
- Total de partos (ciclos) e IEP médio
- Data do último parto e última cobertura
- Histórico reprodutivo resumido

**Para machos (sexo = 'M'):**
- Status reprodutivo atual
- Total de coberturas realizadas e fêmeas únicas cobertas
- Taxa de Concepção Bruta e Ajustada (TCA via Regressão Bayesiana)
- Confiabilidade da estimativa (Baixa / Média / Alta)
- Histórico de utilização reprodutiva

**Query param \`includeGenealogia=true\`:** inclui árvore genealógica de até 3 gerações.`,
  })
  @ApiParam({
    name: 'id',
    description: 'UUID do búfalo',
    type: 'string',
    format: 'uuid',
  })
  @ApiQuery({
    name: 'historicoLimit',
    required: false,
    type: Number,
    description: 'Quantidade de registros no histórico reprodutivo (padrão: 5)',
    example: 5,
  })
  @ApiQuery({
    name: 'includeGenealogia',
    required: false,
    type: Boolean,
    description: 'Se true, inclui árvore genealógica de até 3 gerações na resposta',
    example: false,
  })
  @ApiResponse({
    status: 200,
    description: 'Resumo reprodutivo retornado com sucesso',
    schema: {
      oneOf: [
        { $ref: '#/components/schemas/ResumoReprodutivoFemeaDto' },
        { $ref: '#/components/schemas/ResumoReprodutivoMachoDto' },
      ],
      discriminator: {
        propertyName: 'sexo',
        mapping: {
          F: '#/components/schemas/ResumoReprodutivoFemeaDto',
          M: '#/components/schemas/ResumoReprodutivoMachoDto',
        },
      },
    },
  })
  @ApiResponse({ status: 401, description: 'Não autorizado' })
  @ApiResponse({ status: 403, description: 'Sem acesso à propriedade do búfalo' })
  @ApiResponse({ status: 404, description: 'Búfalo não encontrado' })
  async getResumo(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('historicoLimit') historicoLimit?: number,
    @Query('includeGenealogia') includeGenealogia?: string,
    @User() user?: any,
  ): Promise<ResumoReprodutivoFemeaDto | ResumoReprodutivoMachoDto> {
    const limit = historicoLimit ? Number(historicoLimit) : 5;
    const withGenealogia = includeGenealogia === 'true';

    return this.resumoService.getResumo(id, user, limit, withGenealogia);
  }
}
