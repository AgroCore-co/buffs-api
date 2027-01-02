import { Injectable } from '@nestjs/common';
import { IaClient } from '../../../core/ia/ia-client';
import { AnaliseGenealogicaDto, MachosCompativeisDto, MachoCompativelDto } from './dto';
import { GenealogiaRepositoryDrizzle } from './repositories';
import { LoggerService } from '../../../core/logger/logger.service';

/**
 * Service responsável pela integração com a IA para análises genealógicas.
 *
 * **Funcionalidades:**
 * - Análise de consanguinidade de búfalos
 * - Busca de machos compatíveis para acasalamento
 * - Análise de risco genético
 */
@Injectable()
export class GenealogiaIAService {
  private readonly module = 'GenealogiaIAService';

  constructor(
    private readonly ia: IaClient,
    private readonly logger: LoggerService,
    private readonly genealogiaRepo: GenealogiaRepositoryDrizzle,
  ) {}

  /**
   * Analisa a genealogia completa de um búfalo, incluindo cálculo de consanguinidade
   * e análise de risco genético.
   *
   * @param idBufalo ID do búfalo a ser analisado
   * @param userId ID do usuário (para autenticação na IA)
   * @returns Análise genealógica completa
   */
  async analisarGenealogiaCompleta(idBufalo: string, userId: string, propriedade: string): Promise<AnaliseGenealogicaDto> {
    const dados = await this.ia.consultar<AnaliseGenealogicaDto>({
      rota: '/analise-genealogica', usuario: userId, propriedade, corpo: { idBufalo },
      validar: dados => dados.idBufalo === idBufalo,
    });

    const ids = [
      ...Object.values(dados.ancestrais ?? {}).flat(),
      ...Object.values(dados.descendentes ?? {}).flat(),
      dados.pais?.paiId, dados.pais?.maeId,
    ].filter((id): id is string => Boolean(id));
    const noEscopo = await this.genealogiaRepo.findBufalosByIds(ids, propriedade);
    const filtrarGeracoes = (geracoes: Record<string, string[]> = {}) => Object.fromEntries(
      Object.entries(geracoes).map(([geracao, animais]) => [geracao, animais.filter(id => noEscopo.has(id))])
        .filter(([, animais]) => animais.length),
    );
    const ancestrais = filtrarGeracoes(dados.ancestrais);
    const descendentes = filtrarGeracoes(dados.descendentes);
    const paiId = dados.pais?.paiId;
    const maeId = dados.pais?.maeId;
    return {
      idBufalo,
      sexo: dados.sexo,
      consanguinidade: dados.consanguinidade,
      riscoGenetico: dados.riscoGenetico,
      descricaoRisco: dados.descricaoRisco,
      eFundador: dados.eFundador,
      pais: { paiId: paiId && noEscopo.has(paiId) ? paiId : null, maeId: maeId && noEscopo.has(maeId) ? maeId : null },
      ancestrais,
      descendentes,
      resumo: {
        totalAncestrais: new Set(Object.values(ancestrais).flat()).size,
        totalDescendentes: new Set(Object.values(descendentes).flat()).size,
        geracoesAncestrais: Object.keys(ancestrais).length,
        geracoesDescendentes: Object.keys(descendentes).length,
      },
    };
  }

  /**
   * Encontra machos compatíveis para acasalamento com uma fêmea,
   * baseado no limite de consanguinidade aceitável.
   *
   * @param femeaId ID da fêmea
   * @param maxConsanguinidade Consanguinidade máxima aceitável em % (padrão: 6.25%)
   * @param userId ID do usuário (para autenticação na IA)
   * @returns Lista de machos compatíveis
   */
  async encontrarMachosCompativeis(femeaId: string, maxConsanguinidade: number, userId: string, propriedade: string): Promise<MachosCompativeisDto> {
    const iaData = await this.ia.consultar<MachosCompativeisDto>({
      rota: `/machos-compativeis/${encodeURIComponent(femeaId)}`, usuario: userId, propriedade,
      params: { max_consanguinidade: maxConsanguinidade },
      validar: dados => dados.femeaId === femeaId && Array.isArray(dados.machosCompativeis),
    });

    // Enriquecer: buscar nomes no banco em uma única query
    const ids = (iaData.machosCompativeis ?? []).map((m: any) => m.idBufalo).filter(Boolean);
    const nomesMap = await this.genealogiaRepo.findBufalosByIds(ids, propriedade, true);

    const machosEnriquecidos: MachoCompativelDto[] = (iaData.machosCompativeis ?? []).filter(m => nomesMap.has(m.idBufalo)).map((m: any) => ({
      idBufalo: m.idBufalo,
      nome: nomesMap.get(m.idBufalo) ?? 'Sem nome',
      consanguinidadeEstimada: m.consanguinidadeProle,
      riscoGenetico: (m.riscoConsanguinidade as string).toUpperCase(),
      scoreCompatibilidade: Math.max(0, Math.round((100 - m.consanguinidadeProle * 10) * 100) / 100),
    }));

    this.logger.log(`Encontrados ${machosEnriquecidos.length} machos compatíveis para fêmea ${femeaId}`, {
      module: this.module,
      method: 'encontrarMachosCompativeis',
      femeaId,
    });

    return {
      femeaId,
      machosCompativeis: machosEnriquecidos,
      totalEncontrados: machosEnriquecidos.length,
      limiteConsanguinidade: iaData.limiteConsanguinidade,
    };
  }
}
