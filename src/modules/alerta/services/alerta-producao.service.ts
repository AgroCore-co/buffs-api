import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { IaClient } from '../../../core/ia/ia-client';
import { AlertaRepositoryDrizzle } from '../repositories/alerta.repository.drizzle';
import { ProducaoRepositoryDrizzle } from '../repositories/producao.repository.drizzle';
import { calcularQuedasLocais, janelaDaQueda, QuedaProducao, quedaValida } from '../utils/queda-producao';

const MAX_FALHAS_IA_POR_EXECUCAO = 2;

export interface ExecucaoAgendadaQueda {
  falhasIa: number;
}

@Injectable()
export class AlertaProducaoService {
  private readonly logger = new Logger(AlertaProducaoService.name);

  constructor(
    private readonly ia: IaClient,
    private readonly producaoRepo: ProducaoRepositoryDrizzle,
    private readonly alertas: AlertaRepositoryDrizzle,
  ) {}

  async verificarQuedaProducao(idPropriedade: string, usuario?: string, execucao?: ExecucaoAgendadaQueda): Promise<number> {
    const janela = janelaDaQueda(new Date());
    const hoje = new Date(janela.hoje).toISOString();
    const tentarIa = !execucao || execucao.falhasIa < MAX_FALHAS_IA_POR_EXECUCAO;
    const titular = tentarIa && usuario === undefined ? await this.producaoRepo.titularParaJob(idPropriedade) : null;
    const identidade = usuario ?? titular;

    if (tentarIa && identidade) {
      let resposta: { quedas: QuedaProducao[] } | undefined;
      try {
        resposta = await this.ia.consultar({
          rota: `/quedas/${encodeURIComponent(idPropriedade)}`, usuario: identidade, propriedade: idPropriedade,
          timeoutMs: 8000,
          validar: dados => dados.idPropriedade === idPropriedade && Array.isArray(dados.quedas) &&
            dados.quedas.every(queda => quedaValida(queda, hoje.slice(0, 10))),
        });
      } catch (erro) {
        if (!(erro instanceof ServiceUnavailableException)) throw erro;
        if (execucao) execucao.falhasIa++;
        const esgotou = execucao?.falhasIa === MAX_FALHAS_IA_POR_EXECUCAO;
        this.logger.warn(esgotou
          ? 'IA indisponível após duas falhas no job de quedas. Usando cálculo local nas propriedades restantes.'
          : 'IA indisponível para quedas de produção. Usando cálculo local.');
      }
      if (resposta) return this.alertas.criarQuedasProducao(idPropriedade, resposta.quedas, hoje, titular ?? undefined);
    }

    const ordenhas = await this.producaoRepo.buscarProducoesRecentes(idPropriedade, new Date(janela.inicio).toISOString(), hoje);
    return this.alertas.criarQuedasProducao(idPropriedade, calcularQuedasLocais(ordenhas, janela), hoje);
  }
}
