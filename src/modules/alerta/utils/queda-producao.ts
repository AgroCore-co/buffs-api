import { AlertaConstants } from './alerta.constants';

const DIA_MS = 86_400_000;
export const TIPO_QUEDA_PRODUCAO = 'QUEDA_PRODUCAO';

export interface QuedaProducao {
  idBufala: string;
  data: string;
  percentual: number;
  antes: number;
  agora: number;
  podeSerSecagem: boolean;
  doencaRegistrada: { nome: string; data: string } | null;
  idCiclo?: string;
  dia?: number;
}

interface Ordenha {
  idBufala: string | null;
  idCiclo: string | null;
  dtOrdenha: string;
  qtOrdenha: string | null;
}

export function janelaDaQueda(relogio: Date) {
  const hoje = Date.parse(relogio.toISOString().slice(0, 10));
  const recente = hoje - AlertaConstants.DIAS_ANALISE_PRODUCAO_RECENTE * DIA_MS;
  return { hoje, recente, inicio: recente - AlertaConstants.DIAS_ANALISE_PRODUCAO_HISTORICO * DIA_MS };
}

export function calcularQuedasLocais(ordenhas: Ordenha[], janela: ReturnType<typeof janelaDaQueda>): QuedaProducao[] {
  const ciclos = new Map<string, { idBufala: string; dias: Map<number, { litros: number; ordenhas: number }> }>();
  for (const ordenha of ordenhas) {
    const { idCiclo, idBufala, qtOrdenha } = ordenha;
    const data = Math.floor(Date.parse(ordenha.dtOrdenha) / DIA_MS) * DIA_MS;
    const litros = Number(qtOrdenha);
    if (!idCiclo || !idBufala || !qtOrdenha?.trim() || !Number.isFinite(litros) || litros < 0 ||
        !Number.isFinite(data) || data < janela.inicio || data >= janela.hoje) continue;

    const ciclo = ciclos.get(idCiclo) ?? { idBufala, dias: new Map() };
    const dia = ciclo.dias.get(data) ?? { litros: 0, ordenhas: 0 };
    dia.litros += litros;
    dia.ordenhas++;
    ciclo.dias.set(data, dia);
    ciclos.set(idCiclo, ciclo);
  }

  const quedas: QuedaProducao[] = [];
  for (const [idCiclo, ciclo] of ciclos) {
    const antes = { dias: 0, litros: 0, ordenhas: 0 };
    const agora = { dias: 0, litros: 0, ordenhas: 0 };
    let ultimoDia = janela.recente;
    for (const [data, dia] of ciclo.dias) {
      const periodo = data >= janela.recente ? agora : antes;
      periodo.dias++;
      periodo.litros += dia.litros;
      periodo.ordenhas += dia.ordenhas;
      ultimoDia = Math.max(ultimoDia, data);
    }
    if (antes.dias < AlertaConstants.MIN_REGISTROS_PRODUCAO_30_DIAS ||
        agora.dias < AlertaConstants.MIN_REGISTROS_PRODUCAO_7_DIAS || antes.litros <= 0) continue;
    const mediaHistorica = antes.litros / antes.dias;
    const mediaRecente = agora.litros / agora.dias;
    const razao = Math.max(mediaRecente / mediaHistorica, (agora.litros / agora.ordenhas) / (antes.litros / antes.ordenhas));
    const percentual = 100 - 100 * razao;
    if (percentual >= AlertaConstants.QUEDA_PRODUCAO_PERCENTUAL_MINIMO) {
      quedas.push({ idCiclo, idBufala: ciclo.idBufala, data: new Date(ultimoDia).toISOString().slice(0, 10),
        percentual, antes: mediaHistorica, agora: mediaRecente, podeSerSecagem: false, doencaRegistrada: null });
    }
  }
  return quedas;
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
function dataValida(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(valor);
  return Number.isFinite(data.getTime()) && data.toISOString().startsWith(valor);
}

export function quedaValida(queda: any, hoje: string): queda is QuedaProducao {
  return !!queda && typeof queda.idBufala === 'string' && uuid.test(queda.idBufala) && dataValida(queda.data) && queda.data < hoje &&
    Number.isInteger(queda.dia) && queda.dia >= 0 && queda.dia <= 10000 &&
    [queda.percentual, queda.antes, queda.agora].every(v => Number.isFinite(v) && v >= 0) &&
    queda.percentual > 0 && queda.percentual <= 100 && queda.antes > 0 &&
    typeof queda.podeSerSecagem === 'boolean' &&
    (queda.doencaRegistrada === null || (
      typeof queda.doencaRegistrada?.nome === 'string' && queda.doencaRegistrada.nome.length <= 255 &&
      dataValida(queda.doencaRegistrada.data)
    ));
}

export function diaDoParto(queda: QuedaProducao, hoje: string): string {
  return new Date(Date.parse(hoje) - queda.dia! * DIA_MS).toISOString().slice(0, 10);
}
