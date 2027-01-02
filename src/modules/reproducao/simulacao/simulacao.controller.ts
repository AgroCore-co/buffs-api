import { MachosCompativeisDto } from '../genealogia/dto';
import { Controller, Post, Body, UseGuards, Get, Param, Query, ParseUUIDPipe } from '@nestjs/common';
import { SimulacaoService } from './simulacao.service';
import { SimularAcasalamentoDto, EncontrarMachosCompativeisQueryDto } from './dto';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiParam, ApiQuery } from '@nestjs/swagger';
import { SupabaseAuthGuard } from '../../auth/guards/auth.guard';
import { User } from '../../auth/decorators/user.decorator';

@ApiBearerAuth('JWT-auth')
@UseGuards(SupabaseAuthGuard)
@ApiTags('IA - Simulação')
@Controller('reproducao/simulacao')
export class SimulacaoController {
  constructor(private readonly simulacaoService: SimulacaoService) {}

  @Post()
  @ApiOperation({ summary: 'Simula um acasalamento e prevê o potencial genético da prole' })
  @ApiResponse({ status: 201, description: 'Simulação retornada com sucesso.' })
  @ApiResponse({ status: 400, description: 'Os animais precisam pertencer à mesma propriedade.' })
  @ApiResponse({ status: 404, description: 'Macho ou fêmea indisponível na organização selecionada.' })
  @ApiResponse({ status: 502, description: 'A resposta da IA contém dados inválidos ou fora do escopo autorizado.' })
  preverPotencial(@Body() simularAcasalamentoDto: SimularAcasalamentoDto, @User() user: any) {
    return this.simulacaoService.preverPotencial(simularAcasalamentoDto, user);
  }

  @Get('machos-compativeis/:id_femea')
  @ApiOperation({ summary: 'Encontra machos compatíveis para uma fêmea baseado na consanguinidade' })
  @ApiParam({
    name: 'id_femea',
    description: 'ID da búfala fêmea (UUID)',
    example: 'b8c4a72d-1234-4567-8901-234567890123',
    type: 'string',
  })
  @ApiQuery({
    name: 'maxConsanguinidade',
    description: 'Consanguinidade máxima aceitável em %',
    example: 6.25,
    required: false,
    type: 'number',
  })
  @ApiResponse({ status: 200, description: 'Machos compatíveis e machos a evitar.', type: MachosCompativeisDto })
  @ApiResponse({ status: 404, description: 'Fêmea não encontrada ou não pertence a este usuário.' })
  @ApiResponse({ status: 400, description: 'Limite de consanguinidade inválido.' })
  @ApiResponse({ status: 422, description: 'Consanguinidade ou parâmetros de negócio inválidos para a IA.' })
  @ApiResponse({ status: 503, description: 'Serviço de IA indisponível.' })
  encontrarMachosCompativeis(
    @Param('id_femea', ParseUUIDPipe) id_femea: string,
    @Query() query: EncontrarMachosCompativeisQueryDto,
    @User() user: any,
  ) {
    return this.simulacaoService.encontrarMachosCompativeis(
      {
        idFemea: id_femea,
        maxConsanguinidade: query.maxConsanguinidade ?? 6.25,
      },
      user,
    );
  }
}
