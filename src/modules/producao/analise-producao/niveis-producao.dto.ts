import { ApiProperty } from '@nestjs/swagger';

export const NIVEIS_PRODUCAO = ['Ótima', 'Boa', 'Mediana', 'Fraca'] as const;
export type NivelProducao = typeof NIVEIS_PRODUCAO[number];

export class ReferenciaExternaDto {
  @ApiProperty({ format: 'uuid' })
  idCiclo: string;

  @ApiProperty()
  cria: number;

  @ApiProperty()
  total: number;

  @ApiProperty()
  mediaDia: number;

  @ApiProperty()
  minimoTotal: number;

  @ApiProperty()
  minimoMediaDia: number;

  @ApiProperty({ enum: ['acima', 'abaixo_total', 'abaixo_media', 'abaixo_dos_dois'] })
  situacao: string;

  @ApiProperty()
  duasOrdenhas: boolean;
}
