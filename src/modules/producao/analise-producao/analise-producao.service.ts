import { BadGatewayException, HttpException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { DatabaseService } from '../../../core/database/database.service';
import { IaClient } from '../../../core/ia/ia-client';
import { bufalo, ciclolactacao } from '../../../database/schema';
import { NIVEIS_PRODUCAO, NivelProducao, ReferenciaExternaDto } from './niveis-producao.dto';

interface NivelCiclo {
  idCiclo: string;
  idBufala: string;
  nivel: NivelProducao | null;
  provisorio: boolean;
  motivoSemNivel: string | null;
}

// Os níveis enriquecem consultas que podem usar apenas os dados locais.
const PRAZO_NIVEIS_MS = 2000;
const PRAZO_PREVISAO_MS = 4000;

const situacoes = ['acima', 'abaixo_total', 'abaixo_media', 'abaixo_dos_dois'];
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function registro(valor: unknown): valor is Record<string, unknown> {
  return !!valor && typeof valor === 'object' && !Array.isArray(valor);
}

function nivelValido(dados: unknown): dados is NivelCiclo {
  return registro(dados) && typeof dados.idCiclo === 'string' && uuid.test(dados.idCiclo) &&
    typeof dados.idBufala === 'string' && uuid.test(dados.idBufala) &&
    (dados.nivel === null || NIVEIS_PRODUCAO.some(nivel => nivel === dados.nivel)) &&
    typeof dados.provisorio === 'boolean' && (dados.motivoSemNivel === null || typeof dados.motivoSemNivel === 'string');
}

function referenciaValida(dados: unknown): dados is ReferenciaExternaDto {
  return registro(dados) && typeof dados.idCiclo === 'string' && uuid.test(dados.idCiclo) &&
    typeof dados.duasOrdenhas === 'boolean' && typeof dados.situacao === 'string' && situacoes.includes(dados.situacao) &&
    [dados.cria, dados.total, dados.mediaDia, dados.minimoTotal, dados.minimoMediaDia]
      .every(valor => typeof valor === 'number' && Number.isFinite(valor) && valor >= 0);
}

@Injectable()
export class AnaliseProducaoService {
  private readonly logger = new Logger(AnaliseProducaoService.name);

  constructor(private readonly ia: IaClient, private readonly database: DatabaseService) {}

  async niveis(propriedade: string, usuario: string) {
    const idPropriedade = propriedade.toLowerCase();
    const ciclos = new Map<string, NivelCiclo>();
    const referencias = new Map<string, ReferenciaExternaDto>();

    try {
      const dados = await this.ia.consultar<{ ciclos: unknown[]; referenciaExterna: Record<string, unknown> }>({
        rota: `/niveis-producao/${encodeURIComponent(idPropriedade)}`,
        usuario, propriedade: idPropriedade, timeoutMs: PRAZO_NIVEIS_MS,
        validar: dados => dados.idPropriedade === idPropriedade && Array.isArray(dados.ciclos) && registro(dados.referenciaExterna),
      });
      const duplicados = new Set<string>();
      for (const ciclo of dados.ciclos) {
        if (!nivelValido(ciclo) || duplicados.has(ciclo.idCiclo)) continue;
        if (ciclos.has(ciclo.idCiclo)) {
          duplicados.add(ciclo.idCiclo);
          ciclos.delete(ciclo.idCiclo);
        } else {
          ciclos.set(ciclo.idCiclo, ciclo);
        }
      }
      for (const [id, ref] of Object.entries(dados.referenciaExterna)) {
        if (!uuid.test(id) || !referenciaValida(ref) || ciclos.get(ref.idCiclo)?.idBufala !== id) continue;
        const { idCiclo, cria, total, mediaDia, minimoTotal, minimoMediaDia, situacao, duasOrdenhas } = ref;
        referencias.set(id, { idCiclo, cria, total, mediaDia, minimoTotal, minimoMediaDia, situacao, duasOrdenhas });
      }
    } catch (erro) {
      if (!(erro instanceof HttpException) || ![401, 404, 502, 503].includes(erro.getStatus())) throw erro;
      this.logger.warn(`Níveis de produção indisponíveis (HTTP ${erro.getStatus()}).`);
    }

    return {
      ciclo: (idCiclo: string, idBufala: string) => {
        const nivel = ciclos.get(idCiclo);
        return nivel?.idBufala === idBufala ? nivel : undefined;
      },
      referencia: (idBufala: string) => referencias.get(idBufala),
    };
  }

  async previsao(id: string, usuario: string): Promise<Record<string, unknown>> {
    const idBufala = id.toLowerCase();
    const animal = await this.database.db.query.bufalo.findFirst({
      columns: { idPropriedade: true, sexo: true },
      where: and(eq(bufalo.idBufalo, idBufala), isNull(bufalo.deletedAt)),
    });
    if (!animal?.idPropriedade) throw new NotFoundException('Animal não encontrado.');
    if (animal.sexo !== 'F') throw new UnprocessableEntityException('A previsão requer uma fêmea.');

    const dados = await this.ia.consultar<Record<string, unknown>>({
      rota: `/previsao-ciclo/${encodeURIComponent(idBufala)}`,
      usuario, propriedade: animal.idPropriedade, timeoutMs: PRAZO_PREVISAO_MS,
      validar: dados => dados.idBufala === idBufala &&
        ['em_lactacao', 'fora_de_lactacao', 'sem_previsao'].some(situacao => dados.situacao === situacao) &&
        (dados.ciclo === null || (registro(dados.ciclo) && typeof dados.ciclo.idCiclo === 'string' && uuid.test(dados.ciclo.idCiclo))),
    });
    if (registro(dados.ciclo) && typeof dados.ciclo.idCiclo === 'string') {
      const ciclo = await this.database.db.query.ciclolactacao.findFirst({
        columns: { idCicloLactacao: true },
        where: and(eq(ciclolactacao.idCicloLactacao, dados.ciclo.idCiclo), eq(ciclolactacao.idBufala, idBufala),
          eq(ciclolactacao.idPropriedade, animal.idPropriedade), isNull(ciclolactacao.deletedAt)),
      });
      if (!ciclo) throw new BadGatewayException('A previsão retornou um ciclo fora do escopo da búfala.');
    }
    return dados;
  }
}
