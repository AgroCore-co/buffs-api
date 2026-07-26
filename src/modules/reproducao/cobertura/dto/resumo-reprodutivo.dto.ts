import { ApiProperty } from '@nestjs/swagger';

// ============================================================
// HISTÓRICO RESUMIDO
// ============================================================

/**
 * Registro resumido de cobertura para o histórico da fêmea
 */
export class HistoricoReprodutivoFemeaDto {
  @ApiProperty({ description: 'ID da cobertura', format: 'uuid' })
  idReproducao!: string;

  @ApiProperty({ description: 'Data do evento reprodutivo', example: '2024-03-10' })
  dtEvento!: string;

  @ApiProperty({
    description: 'Tipo de inseminação',
    enum: ['Monta Natural', 'IA', 'IATF', 'TE'],
    example: 'Monta Natural',
  })
  tipoInseminacao!: string;

  @ApiProperty({
    description: 'Status da cobertura',
    enum: ['Em andamento', 'Confirmada', 'Falha', 'Concluída'],
    example: 'Confirmada',
  })
  status!: string;

  @ApiProperty({
    description: 'Tipo de parto registrado (null se ainda não houve parto)',
    enum: ['Normal', 'Cesárea', 'Aborto'],
    nullable: true,
    example: 'Normal',
  })
  tipoParto!: string | null;

  @ApiProperty({
    description: 'Data do parto (preenchida quando tipo_parto é registrado)',
    nullable: true,
    example: '2024-06-15',
  })
  dtParto!: string | null;
}

/**
 * Registro resumido de cobertura para o histórico do macho
 */
export class HistoricoReprodutivoMachoDto {
  @ApiProperty({ description: 'ID da cobertura', format: 'uuid' })
  idReproducao!: string;

  @ApiProperty({ description: 'ID da fêmea coberta', format: 'uuid', nullable: true })
  idBufala!: string | null;

  @ApiProperty({ description: 'Nome da fêmea coberta', nullable: true, example: 'Aurora' })
  nomeBufala!: string | null;

  @ApiProperty({ description: 'Data do evento reprodutivo', example: '2025-03-01' })
  dtEvento!: string;

  @ApiProperty({
    description: 'Tipo de inseminação',
    enum: ['Monta Natural', 'IA', 'IATF', 'TE'],
    example: 'Monta Natural',
  })
  tipoInseminacao!: string;

  @ApiProperty({
    description: 'Status da cobertura',
    enum: ['Em andamento', 'Confirmada', 'Falha', 'Concluída'],
    example: 'Confirmada',
  })
  status!: string;

  @ApiProperty({
    description: 'Tipo de parto registrado (null se ainda não houve parto)',
    nullable: true,
    example: 'Normal',
  })
  tipoParto!: string | null;
}

// ============================================================
// CICLO ATIVO
// ============================================================

/**
 * Informações do ciclo de lactação ativo da fêmea
 */
export class CicloAtivoDto {
  @ApiProperty({ description: 'Número ordinal do ciclo (paridade)', example: 3 })
  numeroCiclo!: number;

  @ApiProperty({ description: 'Dias em lactação desde o parto', example: 45 })
  diasEmLactacao!: number;

  @ApiProperty({
    description: 'Status do ciclo de lactação',
    example: 'Em Lactação',
  })
  status!: string;

  @ApiProperty({ description: 'Data do parto que iniciou o ciclo', example: '2024-06-15' })
  dtParto!: string;
}

// ============================================================
// RESUMO PARA FÊMEAS
// ============================================================

/**
 * DTO de resumo reprodutivo para búfalas fêmeas.
 *
 * Consolida status, ciclo ativo, indicadores reprodutivos e histórico
 * em uma única resposta, eliminando múltiplos round-trips do frontend.
 *
 * Indicadores calculados:
 * - `iepMedioDias`: Intervalo Entre Partos médio (requer ≥ 2 partos)
 * - `situacaoAtual`: estado reprodutivo atual derivado de dados de cobertura e lactação
 */
export class ResumoReprodutivoFemeaDto {
  @ApiProperty({ description: 'Discriminante de sexo', enum: ['F'], example: 'F' })
  sexo!: 'F';

  @ApiProperty({ description: 'ID único da búfala', format: 'uuid' })
  idBufalo!: string;

  @ApiProperty({ description: 'Nome da búfala', example: 'Aurora' })
  nome!: string;

  @ApiProperty({ description: 'Brinco de identificação', example: 'IZ-004' })
  brinco!: string;

  @ApiProperty({ description: 'Idade em meses', example: 52 })
  idadeMeses!: number;

  @ApiProperty({ description: 'Nome da raça', example: 'Jafarabadi' })
  raca!: string;

  @ApiProperty({
    description: 'Status reprodutivo textual (derivado de IAR)',
    example: 'Apta (Pós-Parto)',
  })
  statusReprodutivo!: string;

  @ApiProperty({
    description: 'Situação reprodutiva atual',
    enum: ['Vazia', 'Coberta', 'Prenha', 'Em Lactação', 'Período Pós-Parto', 'Aguardando Diagnóstico'],
    example: 'Em Lactação',
  })
  situacaoAtual!: string;

  @ApiProperty({
    description: 'Data da última cobertura registrada',
    nullable: true,
    example: '2024-03-10',
  })
  ultimaCobertura!: string | null;

  @ApiProperty({
    description: 'Dias desde a última cobertura',
    nullable: true,
    example: 340,
  })
  diasDesdeUltimaCobertura!: number | null;

  @ApiProperty({
    description: 'Data do último parto registrado',
    nullable: true,
    example: '2024-06-15',
  })
  ultimoParto!: string | null;

  @ApiProperty({ description: 'Quantidade total de partos (ciclos de lactação)', example: 3 })
  totalCiclos!: number;

  @ApiProperty({
    description: 'Intervalo Entre Partos médio em dias (null se < 2 partos)',
    nullable: true,
    example: 375,
  })
  iepMedioDias!: number | null;

  @ApiProperty({
    description: 'Dados do ciclo de lactação ativo (null se seca ou novilha)',
    type: CicloAtivoDto,
    nullable: true,
  })
  cicloAtivo!: CicloAtivoDto | null;

  @ApiProperty({
    description: 'Histórico reprodutivo resumido (últimos registros)',
    type: [HistoricoReprodutivoFemeaDto],
  })
  historico!: HistoricoReprodutivoFemeaDto[];
}

// ============================================================
// RESUMO PARA MACHOS
// ============================================================

/**
 * DTO de resumo reprodutivo para búfalos machos.
 *
 * Consolida indicadores de performance reprodutiva, incluindo:
 * - Taxa de Concepção Ajustada (TCA) via Regressão Bayesiana
 * - Total de fêmeas únicas cobertas
 * - Histórico de utilização reprodutiva
 */
export class ResumoReprodutivoMachoDto {
  @ApiProperty({ description: 'Discriminante de sexo', enum: ['M'], example: 'M' })
  sexo!: 'M';

  @ApiProperty({ description: 'ID único do búfalo', format: 'uuid' })
  idBufalo!: string;

  @ApiProperty({ description: 'Nome do búfalo', example: 'Titan' })
  nome!: string;

  @ApiProperty({ description: 'Brinco de identificação', example: 'TR-001' })
  brinco!: string;

  @ApiProperty({ description: 'Idade em meses', example: 60 })
  idadeMeses!: number;

  @ApiProperty({ description: 'Nome da raça', example: 'Murrah' })
  raca!: string;

  @ApiProperty({
    description: 'Categoria ABCB (qualidade genética)',
    nullable: true,
    example: 'PO',
  })
  categoriaAbcb!: string | null;

  @ApiProperty({
    description: 'Status reprodutivo geral',
    example: 'Reprodutor Ativo',
  })
  statusReprodutivo!: string;

  @ApiProperty({
    description: 'Data da última cobertura registrada',
    nullable: true,
    example: '2025-03-01',
  })
  ultimaCobertura!: string | null;

  @ApiProperty({
    description: 'Dias desde a última cobertura',
    nullable: true,
    example: 20,
  })
  diasDesdeUltimaCobertura!: number | null;

  @ApiProperty({
    description: 'Total de coberturas realizadas (todas, com ou sem resultado)',
    example: 40,
  })
  totalCoberturasRealizadas!: number;

  @ApiProperty({
    description: 'Total de fêmeas únicas cobertas pelo reprodutor',
    example: 35,
  })
  totalFemeasCobertas!: number;

  @ApiProperty({
    description: 'Total de coberturas que resultaram em prenhez confirmada (parto Normal ou Cesárea)',
    example: 32,
  })
  totalPrenhezes!: number;

  @ApiProperty({
    description: 'Taxa de Concepção Bruta — percentual de prenhezes sobre coberturas com diagnóstico (null se sem coberturas com resultado)',
    nullable: true,
    example: 80.0,
  })
  taxaSucessoReprodutivoPercent!: number | null;

  @ApiProperty({
    description: 'Taxa de Concepção Ajustada (TCA) via Regressão Bayesiana (null se sem coberturas)',
    nullable: true,
    example: 71.7,
  })
  taxaConcepçãoAjustada!: number | null;

  @ApiProperty({
    description: 'Confiabilidade da TCA baseada no volume de observações',
    enum: ['Baixa', 'Média', 'Alta'],
    nullable: true,
    example: 'Alta',
  })
  confiabilidade!: 'Baixa' | 'Média' | 'Alta' | null;

  @ApiProperty({
    description: 'Histórico de coberturas realizadas (últimos registros)',
    type: [HistoricoReprodutivoMachoDto],
  })
  historico!: HistoricoReprodutivoMachoDto[];
}

// ============================================================
// TIPO DISCRIMINADO UNIFICADO
// ============================================================

/**
 * Tipo unificado retornado pela rota GET /reproducao/bufalo/:id/resumo
 * Discriminado pelo campo `sexo` ('F' | 'M')
 */
export type ResumoReprodutivoDto = ResumoReprodutivoFemeaDto | ResumoReprodutivoMachoDto;
