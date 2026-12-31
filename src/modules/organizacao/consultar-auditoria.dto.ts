import { IsDateString, IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationDto } from '../../core/dto/pagination.dto';
import { TIPOS_AUDITORIA_ORGANIZACAO } from '../../database/schema';

const periodo = /^(?!0000)\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d))?$/;

export class ConsultarAuditoriaDto extends PaginationDto {
  // A ausência de page distingue a primeira página por cursor.
  override page: number | undefined = undefined;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(periodo)
  de?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(periodo)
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
  @Matches(/^(?:inicio|[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$/)
  cursor?: string;
}
