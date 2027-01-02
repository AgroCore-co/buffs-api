import { BadRequestException, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { IaClient } from '../../../core/ia/ia-client';
import { AnaliseGenealogicaDto, MachosCompativeisDto, MachoAvaliadoDto } from './dto';
import { GenealogiaRepositoryDrizzle } from './repositories';
import { GenealogiaService } from './genealogia.service';

interface MachoIa {
  idBufalo: string;
  consanguinidadeProle: number;
  riscoConsanguinidade: string;
  paisConhecidos: number;
}

interface MachosIa {
  machosCompativeis: MachoIa[];
  machosEvitar: (MachoIa & { parentesco: string })[];
  paisConhecidosFemea: number;
}

const riscos = ['BAIXO', 'MODERADO', 'ALTO', 'EXTREMO', 'CRÍTICO'];
const paisValidos = (valor: unknown) => valor === 0 || valor === 1 || valor === 2;

function machoValido(valor: unknown): valor is MachoIa {
  if (!valor || typeof valor !== 'object') return false;
  const dados = valor as Partial<MachoIa>;
  return isUUID(dados.idBufalo) && typeof dados.consanguinidadeProle === 'number' &&
    Number.isFinite(dados.consanguinidadeProle) && dados.consanguinidadeProle >= 0 && dados.consanguinidadeProle <= 100 &&
    typeof dados.riscoConsanguinidade === 'string' && riscos.includes(dados.riscoConsanguinidade.toUpperCase()) &&
    paisValidos(dados.paisConhecidos);
}

function machoEvitarValido(valor: unknown): boolean {
  return machoValido(valor) && 'parentesco' in valor && typeof valor.parentesco === 'string' && !!valor.parentesco.trim();
}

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
  constructor(
    private readonly ia: IaClient,
    private readonly genealogia: GenealogiaService,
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
  async analisarGenealogiaCompleta(id: string, userId: string, propriedade: string): Promise<AnaliseGenealogicaDto> {
    const idBufalo = id.toLowerCase();
    const dados = await this.ia.consultar<AnaliseGenealogicaDto>({
      rota: '/analise-genealogica', usuario: userId, propriedade, corpo: { idBufalo },
      validar: dados => dados.idBufalo === idBufalo,
    });

    const ids = [
      ...Object.values(dados.ancestrais ?? {}).flat(),
      ...Object.values(dados.descendentes ?? {}).flat(),
      dados.pais?.paiId, dados.pais?.maeId,
    ].filter((id): id is string => typeof id === 'string' && isUUID(id));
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

  async encontrarMachosCompativeis(id: string, limite: number | undefined, user: { sub: string }): Promise<MachosCompativeisDto> {
    const femeaId = id.toLowerCase();
    const maxConsanguinidade = limite ?? 6.25;
    if (!Number.isFinite(maxConsanguinidade) || maxConsanguinidade < 0 || maxConsanguinidade > 100) {
      throw new BadRequestException('A consanguinidade máxima deve estar entre 0 e 100.');
    }
    const propriedade = await this.genealogia.propriedadeAutorizada(femeaId, user);
    const dados = await this.ia.consultar<MachosIa>({
      rota: `/machos-compativeis/${encodeURIComponent(femeaId)}`, usuario: user.sub, propriedade,
      params: { max_consanguinidade: maxConsanguinidade },
      validar: dados => dados.femeaId === femeaId && dados.limiteConsanguinidade === maxConsanguinidade &&
        paisValidos(dados.paisConhecidosFemea) &&
        Array.isArray(dados.machosCompativeis) && dados.machosCompativeis.every(machoValido) &&
        Array.isArray(dados.machosEvitar) && dados.machosEvitar.every(machoEvitarValido),
    });

    const ids = [...new Set([...dados.machosCompativeis, ...dados.machosEvitar].map(macho => macho.idBufalo.toLowerCase()))];
    const nomes = await this.genealogiaRepo.findBufalosByIds(ids, propriedade, 'machos-ativos');
    const usados = new Set<string>();
    const locais = <T extends MachoIa>(lista: T[]) => lista.filter(macho => {
      const id = macho.idBufalo.toLowerCase();
      if (!nomes.has(id) || usados.has(id)) return false;
      usados.add(id);
      return true;
    });
    const mapear = (macho: MachoIa): MachoAvaliadoDto => ({
      idBufalo: macho.idBufalo.toLowerCase(),
      nome: nomes.get(macho.idBufalo.toLowerCase()) ?? 'Sem nome',
      consanguinidadeEstimada: macho.consanguinidadeProle,
      riscoGenetico: macho.riscoConsanguinidade.toUpperCase(),
      paisConhecidos: macho.paisConhecidos,
    });
    const machosEvitar = locais(dados.machosEvitar).map(macho => ({ ...mapear(macho), parentesco: macho.parentesco }));
    const machosCompativeis = locais(dados.machosCompativeis).map(macho => ({
      ...mapear(macho),
      scoreCompatibilidade: Math.max(0, Math.round((100 - macho.consanguinidadeProle * 10) * 100) / 100),
    }));

    return { femeaId, machosCompativeis, machosEvitar, paisConhecidosFemea: dados.paisConhecidosFemea,
      totalEncontrados: machosCompativeis.length, limiteConsanguinidade: maxConsanguinidade };
  }
}
