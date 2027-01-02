import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { SimulacaoService } from '../simulacao/simulacao.service';
import { GenealogiaIAService } from './genealogia-ia.service';

describe('Escopo das integrações de genealogia e simulação', () => {
  const clienteComResposta = (dados: Record<string, unknown>) => ({
    consultar: jest.fn(async ({ validar }) => {
      if (!validar(dados)) throw new BadGatewayException();
      return dados;
    }),
  }) as any;
  const usuario = { sub: 'usuario' };
  const [femea, macho, evitar, externo, outroParente] = Array.from({ length: 5 }, () => randomUUID());

  it('consulta os IDs das duas listas de uma vez e prioriza o aviso quando um macho aparece em ambas', async () => {
    const compativel = { idBufalo: macho, riscoConsanguinidade: 'baixo', consanguinidadeProle: 0, paisConhecidos: 0 };
    const critico = { idBufalo: evitar, riscoConsanguinidade: 'Crítico', consanguinidadeProle: 25, paisConhecidos: 2 };
    const cliente = clienteComResposta({
      femeaId: femea, limiteConsanguinidade: 5, paisConhecidosFemea: 1,
      machosCompativeis: [compativel, compativel, { ...compativel, idBufalo: externo }, critico],
      machosEvitar: [{ ...critico, parentesco: 'pai-filha' }, { ...critico, idBufalo: outroParente, parentesco: 'meio-irmãos' }],
    });
    const repo = { findBufalosByIds: jest.fn().mockResolvedValue(new Map([[macho, 'Touro local'], [evitar, 'Touro a evitar']])) } as any;
    const genealogia = { propriedadeAutorizada: jest.fn().mockResolvedValue('fazenda-a') } as any;
    const ia = new GenealogiaIAService(cliente, genealogia, repo);
    const simulacao = new SimulacaoService(cliente, genealogia, ia, repo);
    const resultado = await ia.encontrarMachosCompativeis(femea, 5, usuario);
    expect(await simulacao.encontrarMachosCompativeis({ idFemea: femea, maxConsanguinidade: 5 }, usuario)).toEqual(resultado);
    expect(resultado).toEqual({
      femeaId: femea, totalEncontrados: 1, limiteConsanguinidade: 5, paisConhecidosFemea: 1,
      machosCompativeis: [{ idBufalo: macho, nome: 'Touro local', paisConhecidos: 0,
        consanguinidadeEstimada: 0, riscoGenetico: 'BAIXO', scoreCompatibilidade: 100 }],
      machosEvitar: [{ idBufalo: evitar, nome: 'Touro a evitar', paisConhecidos: 2,
        consanguinidadeEstimada: 25, riscoGenetico: 'CRÍTICO', parentesco: 'pai-filha' }],
    });
    expect(repo.findBufalosByIds).toHaveBeenCalledTimes(2);
    expect(repo.findBufalosByIds).toHaveBeenCalledWith([macho, externo, evitar, outroParente], 'fazenda-a', 'machos-ativos');
  });

  it('recusa limite inválido e contrato malformado antes de buscar candidatos', async () => {
    const cliente = clienteComResposta({ femeaId: femea, limiteConsanguinidade: 0, paisConhecidosFemea: 3,
      machosCompativeis: [], machosEvitar: [] });
    const repo = { findBufalosByIds: jest.fn() } as any;
    const genealogia = { propriedadeAutorizada: jest.fn().mockResolvedValue('fazenda-a') } as any;
    const ia = new GenealogiaIAService(cliente, genealogia, repo);
    await expect(ia.encontrarMachosCompativeis(femea, 101, usuario)).rejects.toThrow(BadRequestException);
    expect(cliente.consultar).not.toHaveBeenCalled();
    await expect(ia.encontrarMachosCompativeis(femea, 0, usuario)).rejects.toThrow(BadGatewayException);
    expect(cliente.consultar).toHaveBeenCalledWith(expect.objectContaining({ params: { max_consanguinidade: 0 } }));
    expect(repo.findBufalosByIds).not.toHaveBeenCalled();
  });

  it('retira parentes externos e referências a material da análise genealógica', async () => {
    const cliente = clienteComResposta({
      idBufalo: femea,
      pais: { paiId: 'material:semen', maeId: outroParente },
      ancestrais: { geracao_1: ['material:semen', outroParente] },
      descendentes: { geracao_1: [externo] },
    });
    const repo = { findBufalosByIds: jest.fn().mockResolvedValue(new Map([[outroParente, 'Mãe']])) } as any;
    const ia = new GenealogiaIAService(cliente, {} as any, repo);
    expect(await ia.analisarGenealogiaCompleta(femea, 'usuario', 'fazenda-a')).toMatchObject({
      pais: { paiId: null, maeId: outroParente },
      ancestrais: { geracao_1: [outroParente] },
      descendentes: {},
      resumo: { totalAncestrais: 1, totalDescendentes: 0, geracoesAncestrais: 1, geracoesDescendentes: 0 },
    });
    expect(repo.findBufalosByIds.mock.calls[0][0]).not.toContain('material:semen');
  });

  it('rejeita cruzamento entre propriedades antes de chamar a integração', async () => {
    const cliente = { consultar: jest.fn() } as any;
    const genealogia = { propriedadeAutorizada: jest.fn().mockResolvedValueOnce('fazenda-a').mockResolvedValueOnce('fazenda-b') } as any;
    const simulacao = new SimulacaoService(cliente, genealogia, {} as any, {} as any);
    await expect(simulacao.preverPotencial({ idMacho: macho, idFemea: femea }, usuario)).rejects.toThrow(BadRequestException);
    expect(cliente.consultar).not.toHaveBeenCalled();
  });

  it.each(['potencial', 'produção'])('recusa toda a simulação que referencia outro escopo no bloco de %s', async bloco => {
    const cliente = clienteComResposta({
      machoId: macho, femeaId: femea,
      potencialCria: { grupos: [{ animais: [{ id: bloco === 'potencial' ? externo : femea }] }] },
      producaoFamilia: { mae: null, filhasTouro: { animais: [{ id: bloco === 'produção' ? externo : femea }], totalCiclo: 997 }, fazenda: null },
    });
    const genealogia = { propriedadeAutorizada: jest.fn().mockResolvedValue('fazenda-a') } as any;
    const repo = { findBufalosByIds: jest.fn().mockResolvedValue(new Map([[femea, 'Búfala'], [macho, 'Touro']])) } as any;
    const simulacao = new SimulacaoService(cliente, genealogia, {} as any, repo);
    await expect(simulacao.preverPotencial({ idMacho: macho, idFemea: femea }, usuario)).rejects.toThrow(BadGatewayException);
  });
});
