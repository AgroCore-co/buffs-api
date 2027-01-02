import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { User } from '../../auth/decorators/user.decorator';
import { SupabaseAuthGuard } from '../../auth/guards/auth.guard';
import { AnaliseProducaoService } from './analise-producao.service';

@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@ApiTags('Produção')
@Controller('producao')
export class AnaliseProducaoController {
  constructor(private readonly analise: AnaliseProducaoService) {}

  @Get('previsao-ciclo/:id_bufala')
  @ApiOperation({ summary: 'Consulta a previsão do ciclo de lactação da búfala' })
  @ApiResponse({
    status: 200, description: 'Previsão de ciclo fornecida pela IA.',
    schema: { type: 'object', additionalProperties: true, required: ['idBufala', 'situacao', 'ciclo'],
      properties: {
        idBufala: { type: 'string', format: 'uuid' },
        situacao: { type: 'string', enum: ['em_lactacao', 'fora_de_lactacao', 'sem_previsao'] },
        ciclo: { type: 'object', nullable: true },
        secagem: { type: 'object', nullable: true },
        prenhez: { type: 'object', nullable: true },
        quedaBrusca: { type: 'object', nullable: true },
      },
    },
  })
  @ApiResponse({ status: 403, description: 'Acesso à previsão recusado.' })
  @ApiResponse({ status: 404, description: 'Animal não encontrado no escopo da requisição.' })
  @ApiResponse({ status: 422, description: 'A previsão requer uma fêmea.' })
  @ApiResponse({ status: 502, description: 'Resposta inválida da IA.' })
  @ApiResponse({ status: 503, description: 'Serviço de IA indisponível.' })
  prever(@Param('id_bufala', ParseUUIDPipe) idBufala: string, @User() user: { sub: string }) {
    return this.analise.previsao(idBufala, user.sub);
  }
}
