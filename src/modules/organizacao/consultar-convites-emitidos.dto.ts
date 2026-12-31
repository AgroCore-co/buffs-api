import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { ESTADOS_CONVITE, type ConsultaConvitesEmitidos } from '../../core/organizacao/organizacao.repository';
import { CURSOR_CONSULTA, PERIODO_CONSULTA } from './validacao-consultas';

export class ConsultarConvitesEmitidosDto implements ConsultaConvitesEmitidos {
  @ApiPropertyOptional({ enum: ESTADOS_CONVITE })
  @IsOptional()
  @IsIn(ESTADOS_CONVITE)
  estado?: ConsultaConvitesEmitidos['estado'];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  idUsuario?: string;

  @ApiPropertyOptional({ description: 'Data UTC ou instante com fuso, incluindo o início do período.' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(PERIODO_CONSULTA)
  de?: string;

  @ApiPropertyOptional({ description: 'Data UTC ou instante com fuso, incluindo o fim do período.' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(PERIODO_CONSULTA)
  ate?: string;

  @ApiPropertyOptional({ description: 'Use inicio ou o proximoCursor retornado pela página anterior.' })
  @IsOptional()
  @Matches(CURSOR_CONSULTA)
  cursor?: string;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
