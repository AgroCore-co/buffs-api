import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { CARGOS_ORGANIZACAO, type ConsultaMembros } from '../../core/organizacao/organizacao.repository';
import { Cargo } from '../usuario/enums/cargo.enum';
import { CURSOR_CONSULTA } from './validacao-consultas';

export class ConsultarMembrosDto implements ConsultaMembros {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  idPropriedade?: string;

  @ApiPropertyOptional({ enum: CARGOS_ORGANIZACAO })
  @IsOptional()
  @IsIn(CARGOS_ORGANIZACAO)
  cargoOrganizacao?: ConsultaMembros['cargoOrganizacao'];

  @ApiPropertyOptional({ enum: Cargo })
  @IsOptional()
  @IsEnum(Cargo)
  cargoPropriedade?: Cargo;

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
