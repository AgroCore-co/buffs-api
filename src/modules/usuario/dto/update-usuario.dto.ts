import { PartialType } from '@nestjs/swagger';
import { BaseUsuarioDto } from './base-usuario.dto';

export class UpdateUsuarioDto extends PartialType(BaseUsuarioDto) {}
