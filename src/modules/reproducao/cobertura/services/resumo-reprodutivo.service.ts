import { Injectable, NotFoundException, InternalServerErrorException } from '@nestjs/common';
import { DatabaseService } from '../../../../core/database/database.service';
import { AuthHelperService } from '../../../../core/services/auth-helper.service';
import { LoggerService } from '../../../../core/logger/logger.service';
import { eq, desc, and, isNull, or, sql } from 'drizzle-orm';
import { dadosreproducao, ciclolactacao } from '../../../../database/schema';
import {
  ResumoReprodutivoDto,
  ResumoReprodutivoFemeaDto,
  ResumoReprodutivoMachoDto,
  CicloAtivoDto,
  HistoricoReprodutivoFemeaDto,
  HistoricoReprodutivoMachoDto,
} from '../dto/resumo-reprodutivo.dto';
import {
  buscarCicloAtivo,
  contarCiclosTotais,
  calcularIEPMedio,
  buscarHistoricoCoberturasTouro,
  estatisticasRebanho,
} from '../utils/reproducao-queries-drizzle.util';
import { calcularIdadeEmMeses, determinarStatusFemea, calcularDiasDesdeData } from '../utils/reproducao-helpers.util';
import { calcularIVR, calcularMediaRebanho, DadosIVR } from '../utils/calcular-ivr.util';
import { calcularFPProntidao, calcularFPIdade, calcularFPHistorico, calcularFPLactacao, calcularIAR } from '../utils/calcular-iar.util';
import { GenealogiaService } from '../../genealogia/genealogia.service';

/**
 * Service agregador para o resumo reprodutivo por búfalo.
 *
 * Consolida em uma única resposta informações provenientes de:
 * - Dados do animal (raça, sexo, idade)
 * - Coberturas / Inseminações
 * - Ciclos de lactação (para fêmeas)
 * - Indicadores IAR (fêmeas) e IVR (machos)
 *
 * Todos os utilitários de cálculo são reutilizados dos módulos existentes.
 */
@Injectable()
export class ResumoReprodutivoService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authHelper: AuthHelperService,
    private readonly logger: LoggerService,
    private readonly genealogiaService: GenealogiaService,
  ) {}

  /**
   * Retorna resumo reprodutivo completo de um búfalo (fêmea ou macho).
   *
   * @param idBufalo - UUID do búfalo
   * @param user - Objeto do usuário autenticado (via SupabaseAuthGuard)
   * @param historicoLimit - Quantidade máxima de registros no histórico (padrão: 5)
   * @param includeGenealogia - Se true, inclui árvore genealógica na resposta
   */
  async getResumo(idBufalo: string, user: any, historicoLimit = 5, includeGenealogia = false): Promise<ResumoReprodutivoDto> {
    // ================================================================
    // 1. BUSCAR ANIMAL + VALIDAR OWNERSHIP
    // ================================================================
    const bufalo = await this.databaseService.db.query.bufalo.findFirst({
      where: (b, { eq, isNull, and }) => and(eq(b.idBufalo, idBufalo), isNull(b.deletedAt)),
      with: {
        raca: { columns: { nome: true } },
      },
    });

    if (!bufalo) {
      throw new NotFoundException(`Búfalo com ID ${idBufalo} não encontrado.`);
    }

    if (!bufalo.idPropriedade) {
      throw new NotFoundException('Búfalo sem propriedade vinculada.');
    }

    const userId = await this.authHelper.getUserId(user);
    await this.authHelper.validatePropriedadeAccess(userId, bufalo.idPropriedade);

    // ================================================================
    // 2. CALCULAR IDADE
    // ================================================================
    const idadeMeses = bufalo.dtNascimento ? calcularIdadeEmMeses(bufalo.dtNascimento) : 0;
    const nomeRaca = (bufalo as any).raca?.nome || 'Não informada';

    // ================================================================
    // 3. GENEALOGIA (opcional)
    // ================================================================
    let genealogia: any = undefined;
    if (includeGenealogia) {
      try {
        genealogia = await this.genealogiaService.construirArvoreCompleta(idBufalo, 3, bufalo.idPropriedade);
      } catch (err) {
        this.logger.warn('Falha ao buscar genealogia no resumo reprodutivo', {
          module: 'ResumoReprodutivoService',
          idBufalo,
        });
      }
    }

    // ================================================================
    // 4. BRANCH: FÊMEA ou MACHO
    // ================================================================
    if (bufalo.sexo === 'F') {
      return this.buildResumoFemea(bufalo, idadeMeses, nomeRaca, historicoLimit, genealogia);
    } else {
      return this.buildResumoMacho(bufalo, idadeMeses, nomeRaca, historicoLimit, genealogia);
    }
  }

  // ================================================================
  // RESUMO PARA FÊMEAS
  // ================================================================

  private async buildResumoFemea(
    bufalo: any,
    idadeMeses: number,
    nomeRaca: string,
    historicoLimit: number,
    genealogia?: any,
  ): Promise<ResumoReprodutivoFemeaDto> {
    const idBufalo = bufalo.idBufalo;

    // Executar queries em paralelo para reduzir latência
    const [cicloAtivo, totalCiclos, coberturasRecentes, todosOsCiclos] = await Promise.all([
      buscarCicloAtivo(this.databaseService, idBufalo, this.logger),
      contarCiclosTotais(this.databaseService, idBufalo, this.logger),
      // Histórico de coberturas da fêmea (como receptora)
      this.databaseService.db.query.dadosreproducao.findMany({
        where: and(
          eq(dadosreproducao.idBufala, idBufalo),
          isNull(dadosreproducao.deletedAt),
        ),
        orderBy: [desc(dadosreproducao.dtEvento)],
        limit: historicoLimit,
        columns: {
          idReproducao: true,
          dtEvento: true,
          tipoInseminacao: true,
          status: true,
          tipoParto: true,
        },
      }),
      // Todos os ciclos de lactação para encontrar a data do último parto
      this.databaseService.db.query.ciclolactacao.findMany({
        where: eq(ciclolactacao.idBufala, idBufalo),
        orderBy: [desc(ciclolactacao.dtParto)],
        limit: 1,
        columns: { dtParto: true },
      }),
    ]);

    // IEP médio (requer ≥ 2 partos)
    const iepMedioDias = await calcularIEPMedio(this.databaseService, idBufalo, totalCiclos, this.logger);

    // Última cobertura
    const ultimaCoberturaRow = coberturasRecentes[0];
    const ultimaCobertura = ultimaCoberturaRow?.dtEvento || null;
    const diasDesdeUltimaCobertura = ultimaCobertura ? calcularDiasDesdeData(ultimaCobertura) : null;

    // Último parto
    const ultimoParto = todosOsCiclos[0]?.dtParto || null;

    // Ciclo ativo e dias em lactação
    let cicloAtivoDto: CicloAtivoDto | null = null;
    let diasPosParto: number | null = null;
    let statusLactacao = 'Seca';

    if (cicloAtivo) {
      diasPosParto = calcularDiasDesdeData(cicloAtivo.dtParto);
      if (cicloAtivo.status === 'Em Lactação') {
        statusLactacao = 'Em Lactação';
      }
      cicloAtivoDto = {
        numeroCiclo: totalCiclos,
        diasEmLactacao: diasPosParto,
        status: cicloAtivo.status ?? 'Em Lactação',
        dtParto: cicloAtivo.dtParto,
      };
    }

    // Status reprodutivo via IAR
    const fp_prontidao = calcularFPProntidao(totalCiclos, idadeMeses, diasPosParto);
    const fp_idade = calcularFPIdade(idadeMeses, totalCiclos);
    const fp_historico = calcularFPHistorico(totalCiclos, iepMedioDias);
    const fp_lactacao = calcularFPLactacao(statusLactacao, statusLactacao === 'Em Lactação' ? diasPosParto : null);
    calcularIAR({ fp_prontidao, fp_idade, fp_historico, fp_lactacao }); // score calculado — útil para logs futuros

    const statusReprodutivo = determinarStatusFemea(fp_prontidao, totalCiclos, diasPosParto);

    // Situação atual
    const situacaoAtual = this.determinarSituacaoFemea(ultimaCoberturaRow, cicloAtivo, diasPosParto);

    // Histórico
    const historico: HistoricoReprodutivoFemeaDto[] = coberturasRecentes.map((c) => ({
      idReproducao: c.idReproducao,
      dtEvento: c.dtEvento,
      tipoInseminacao: c.tipoInseminacao || 'Não informado',
      status: c.status || 'Não informado',
      tipoParto: c.tipoParto || null,
      dtParto: null, // dtParto não está na tabela dadosreproducao diretamente, fica no ciclo
    }));

    const resultado: ResumoReprodutivoFemeaDto = {
      sexo: 'F',
      idBufalo,
      nome: bufalo.nome,
      brinco: bufalo.brinco || 'S/N',
      idadeMeses,
      raca: nomeRaca,
      statusReprodutivo,
      situacaoAtual,
      ultimaCobertura,
      diasDesdeUltimaCobertura,
      ultimoParto,
      totalCiclos,
      iepMedioDias,
      cicloAtivo: cicloAtivoDto,
      historico,
      ...(genealogia !== undefined ? { genealogia } : {}),
    };

    return resultado;
  }

  /**
   * Determina a situação reprodutiva atual da fêmea baseada em coberturas e ciclos.
   */
  private determinarSituacaoFemea(ultimaCobertura: any, cicloAtivo: any, diasPosParto: number | null): string {
    if (!ultimaCobertura && !cicloAtivo) {
      return 'Vazia';
    }

    if (cicloAtivo?.status === 'Em Lactação' && diasPosParto !== null && diasPosParto < 45) {
      return 'Período Pós-Parto';
    }

    if (ultimaCobertura?.status === 'Em andamento') {
      const diasDesde = calcularDiasDesdeData(ultimaCobertura.dtEvento);
      if (diasDesde >= 30 && diasDesde <= 90) {
        return 'Aguardando Diagnóstico';
      }
      return 'Coberta';
    }

    if (ultimaCobertura?.status === 'Confirmada' && !ultimaCobertura?.tipoParto) {
      return 'Prenha';
    }

    if (cicloAtivo?.status === 'Em Lactação') {
      return 'Em Lactação';
    }

    return 'Vazia';
  }

  // ================================================================
  // RESUMO PARA MACHOS
  // ================================================================

  private async buildResumoMacho(
    bufalo: any,
    idadeMeses: number,
    nomeRaca: string,
    historicoLimit: number,
    genealogia?: any,
  ): Promise<ResumoReprodutivoMachoDto> {
    const idBufalo = bufalo.idBufalo;

    // Estatísticas do rebanho (para TCA bayesiana)
    const { totalPrenhezes: prenhezesProp, totalCoberturas: coberturaProp } = await estatisticasRebanho(
      this.databaseService,
      bufalo.idPropriedade,
      this.logger,
    );
    const mr_tc = calcularMediaRebanho(prenhezesProp, coberturaProp);

    // Histórico do reprodutor (coberturas com resultado)
    const historicoPesado = await buscarHistoricoCoberturasTouro(this.databaseService, idBufalo, this.logger);

    // Todas as coberturas do macho (com ou sem resultado) — para total real e histórico resumido
    const todasCoberturas = await this.databaseService.db.query.dadosreproducao.findMany({
      where: and(
        or(
          eq(dadosreproducao.idBufalo, idBufalo),
        ),
        isNull(dadosreproducao.deletedAt),
      ),
      orderBy: [desc(dadosreproducao.dtEvento)],
      columns: {
        idReproducao: true,
        idBufala: true,
        dtEvento: true,
        tipoInseminacao: true,
        status: true,
        tipoParto: true,
      },
      with: {
        bufalo_idBufala: {
          columns: { nome: true },
        },
      },
    });

    // Total de coberturas realizadas (Monta Natural)
    const totalCoberturasRealizadas = todasCoberturas.length;

    // Fêmeas únicas cobertas
    const femeasUnicas = new Set(todasCoberturas.map((c) => c.idBufala).filter(Boolean));
    const totalFemeasCobertas = femeasUnicas.size;

    // Coberturas com diagnóstico concluído (para TCA)
    const coberturasComResultado = todasCoberturas.filter((c) => c.tipoParto !== null);
    const totalPrenhezes = coberturasComResultado.filter((c) => c.tipoParto === 'Normal' || c.tipoParto === 'Cesárea').length;
    const nCoberturasComResultado = coberturasComResultado.length;
    const tcb_touro = nCoberturasComResultado > 0 ? (totalPrenhezes / nCoberturasComResultado) * 100 : 0;

    // Taxa de Sucesso Bruta (null se sem coberturas com resultado)
    const taxaSucessoReprodutivoPercent = nCoberturasComResultado > 0 ? Math.round(tcb_touro * 10) / 10 : null;

    // IVR (Taxa de Concepção Ajustada)
    let taxaConcepçãoAjustada: number | null = null;
    let confiabilidade: 'Baixa' | 'Média' | 'Alta' | null = null;

    if (totalCoberturasRealizadas > 0) {
      const dadosIVR: DadosIVR = {
        n_touro: nCoberturasComResultado,
        tcb_touro,
        mr_tc,
      };
      const resultadoIVR = calcularIVR(dadosIVR);
      taxaConcepçãoAjustada = resultadoIVR.tca;
      confiabilidade = resultadoIVR.confiabilidade;
    }

    // Última cobertura
    const ultimaCobertura = todasCoberturas[0]?.dtEvento || historicoPesado.ultima_cobertura || null;
    const diasDesdeUltimaCobertura = ultimaCobertura ? calcularDiasDesdeData(ultimaCobertura) : null;

    // Status reprodutivo do macho
    const statusReprodutivo = this.determinarStatusMacho(idadeMeses, totalCoberturasRealizadas, diasDesdeUltimaCobertura);

    // Histórico resumido (últimas N coberturas)
    const historico: HistoricoReprodutivoMachoDto[] = todasCoberturas.slice(0, historicoLimit).map((c) => ({
      idReproducao: c.idReproducao,
      idBufala: c.idBufala || null,
      nomeBufala: (c as any).bufalo_idBufala?.nome || null,
      dtEvento: c.dtEvento,
      tipoInseminacao: c.tipoInseminacao || 'Não informado',
      status: c.status || 'Não informado',
      tipoParto: c.tipoParto || null,
    }));

    const resultado: ResumoReprodutivoMachoDto = {
      sexo: 'M',
      idBufalo,
      nome: bufalo.nome,
      brinco: bufalo.brinco || 'S/N',
      idadeMeses,
      raca: nomeRaca,
      categoriaAbcb: bufalo.categoria || null,
      statusReprodutivo,
      ultimaCobertura,
      diasDesdeUltimaCobertura,
      totalCoberturasRealizadas,
      totalFemeasCobertas,
      totalPrenhezes,
      taxaSucessoReprodutivoPercent,
      taxaConcepçãoAjustada,
      confiabilidade,
      historico,
      ...(genealogia !== undefined ? { genealogia } : {}),
    };

    return resultado;
  }

  /**
   * Determina o status reprodutivo textual do macho.
   */
  private determinarStatusMacho(idadeMeses: number, totalCoberturas: number, diasDesdeUltima: number | null): string {
    if (idadeMeses < 24) {
      return 'Inapto - Idade Insuficiente';
    }

    if (totalCoberturas === 0) {
      return 'Sem Histórico Reprodutivo';
    }

    // Descanso recomendado: máximo 1 cobertura a cada 2-3 dias
    if (diasDesdeUltima !== null && diasDesdeUltima < 2) {
      return 'Em Descanso Reprodutivo';
    }

    return 'Reprodutor Ativo';
  }
}
