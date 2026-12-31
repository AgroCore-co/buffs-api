import { IsDateString, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationDto } from '../../core/dto/pagination.dto';
import { TIPOS_AUDITORIA_ORGANIZACAO } from '../../database/schema';

import { CURSOR_CONSULTA, PERIODO_CONSULTA } from './validacao-consultas';

export class ConsultarAuditoriaDto extends PaginationDto {
  // A ausência de page distingue a primeira página por cursor.
  override page: number | undefined = undefined;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(PERIODO_CONSULTA)
  de?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(PERIODO_CONSULTA)
  ate?: string;

  @IsOptional()
  @IsIn(TIPOS_AUDITORIA_ORGANIZACAO)
  tipo?: (typeof TIPOS_AUDITORIA_ORGANIZACAO)[number];

  @IsOptional()
  @IsUUID()
  idUsuario?: string;

  @IsOptional()
  @IsUUID()
  idPropriedade?: string;

  @IsOptional()
  @Matches(CURSOR_CONSULTA)
  cursor?: string;
}
