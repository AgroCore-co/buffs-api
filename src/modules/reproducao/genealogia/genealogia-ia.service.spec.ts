import { BadRequestException } from '@nestjs/common';
import { BadGatewayException } from '@nestjs/common';
import { SimulacaoService } from '../simulacao/simulacao.service';
import { GenealogiaIAService } from './genealogia-ia.service';

describe('Escopo das integrações de genealogia e simulação', () => {
  const clienteComResposta = (dados: Record<string, unknown>) => ({
    consultar: jest.fn(async ({ validar }) => {
      if (!validar(dados)) throw new BadGatewayException();
      return dados;
    }),
  }) as any;
  const logger = { log: jest.fn(), debug: jest.fn() } as any;

  it('descarta candidatos externos e recalcula o total nas duas rotas', async () => {
    const dados = {
      femeaId: 'femea',
      machosCompativeis: [
        { idBufalo: 'local', riscoConsanguinidade: 'baixo', consanguinidadeProle: 1 },
        { idBufalo: 'externo', riscoConsanguinidade: 'baixo', consanguinidadeProle: 2 },
      ],
    };
    const cliente = clienteComResposta(dados);
    const repo = { findBufalosByIds: jest.fn().mockResolvedValue(new Map([['local', 'Macho local']])) } as any;
    const genealogia = { propriedadeAutorizada: jest.fn().mockResolvedValue('fazenda-a') } as any;
    const ia = new GenealogiaIAService(cliente, logger, repo);
    const simulacao = new SimulacaoService(cliente, genealogia, ia);
    const respostas = [
      await ia.encontrarMachosCompativeis('femea', 6.25, 'usuario', 'fazenda-a'),
      await simulacao.encontrarMachosCompativeis({ idFemea: 'femea', maxConsanguinidade: 6.25 }, { sub: 'usuario' }),
    ];
    for (const resposta of respostas) {
      expect(resposta).toMatchObject({ femeaId: 'femea', totalEncontrados: 1, machosCompativeis: [{ idBufalo: 'local' }] });
    }
    expect(repo.findBufalosByIds).toHaveBeenNthCalledWith(1, ['local', 'externo'], 'fazenda-a', true);
    expect(repo.findBufalosByIds).toHaveBeenNthCalledWith(2, ['local', 'externo'], 'fazenda-a', true);
  });

  it('retira parentes externos da análise genealógica e recalcula o resumo', async () => {
    const cliente = clienteComResposta({
      idBufalo: 'raiz',
      pais: { paiId: 'externo', maeId: 'local' },
      ancestrais: { geracao_1: ['externo', 'local'] },
      descendentes: { geracao_1: ['externo'] },
    });
    const repo = { findBufalosByIds: jest.fn().mockResolvedValue(new Map([['local', 'Mãe']])) } as any;
    const ia = new GenealogiaIAService(cliente, logger, repo);
    expect(await ia.analisarGenealogiaCompleta('raiz', 'usuario', 'fazenda-a')).toMatchObject({
      idBufalo: 'raiz',
      pais: { paiId: null, maeId: 'local' },
      ancestrais: { geracao_1: ['local'] },
      descendentes: {},
      resumo: { totalAncestrais: 1, totalDescendentes: 0, geracoesAncestrais: 1, geracoesDescendentes: 0 },
    });
  });

  it('rejeita cruzamento entre propriedades antes de chamar a integração', async () => {
    const cliente = { consultar: jest.fn() } as any;
    const genealogia = { propriedadeAutorizada: jest.fn().mockResolvedValueOnce('fazenda-a').mockResolvedValueOnce('fazenda-b') } as any;
    const simulacao = new SimulacaoService(cliente, genealogia, {} as any);
    await expect(simulacao.preverPotencial({ idMacho: 'macho', idFemea: 'femea' }, { sub: 'usuario' })).rejects.toThrow(BadRequestException);
    expect(cliente.consultar).not.toHaveBeenCalled();
  });
});
