import { BadGatewayException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { AlertaProducaoService } from './alerta-producao.service';
import { calcularQuedasLocais, janelaDaQueda } from '../utils/queda-producao';

describe('Cálculo local da queda de produção', () => {
  const janela = janelaDaQueda(new Date('2026-12-18T04:00:00Z'));
  const ordenhas = (antes: number[], agora: number[]) => [
    ...Array.from({ length: 10 }, (_, i) => antes.map(qt => ({ dtOrdenha: `2026-12-${String(i + 1).padStart(2, '0')}T12:00:00Z`, qtOrdenha: String(qt) }))).flat(),
    ...Array.from({ length: 3 }, (_, i) => agora.map(qt => ({ dtOrdenha: `2026-12-${12 + i}T12:00:00Z`, qtOrdenha: String(qt) }))).flat(),
  ].map(item => ({ ...item, idBufala: 'bufala', idCiclo: 'ciclo' }));

  it.each([
    [[8], [5, 5], undefined],
    [[5, 5], [5], undefined],
    [[5, 5], [2.5, 2.5], 50],
    [[8], [2, 2], 50],
    [[10], [8.01], undefined],
  ])('compara as duas medidas de %j para %j', (antes, agora, esperado) => {
    expect(calcularQuedasLocais(ordenhas(antes, agora), janela)[0]?.percentual).toBe(esperado);
  });

  it('exclui dias incompletos, datas futuras, quantidades inválidas e ordenhas de outro ciclo', () => {
    const dados: Parameters<typeof calcularQuedasLocais>[0] = ordenhas([8], [0]);
    const modelo = dados.at(-1)!;
    // 17/12 à noite no fuso do registro já é 18/12 em UTC.
    dados.push({ ...modelo, dtOrdenha: '2026-12-17T23:00:00-03:00', qtOrdenha: '500' },
      { ...modelo, dtOrdenha: '2026-12-19T12:00:00Z', qtOrdenha: '500' },
      { ...modelo, qtOrdenha: '-1' }, { ...modelo, qtOrdenha: null },
      { ...modelo, qtOrdenha: '500', idCiclo: 'outro' });
    expect(calcularQuedasLocais(dados, janela)).toEqual([expect.objectContaining({ percentual: 100, agora: 0, idCiclo: 'ciclo' })]);
    const semAmostra = dados.filter(item => !item.dtOrdenha.startsWith('2026-12-12'));
    expect(calcularQuedasLocais(semAmostra, janela)).toEqual([]);
  });
});

describe('Seleção da fonte das quedas', () => {
  const montar = () => {
    const ia = { consultar: jest.fn() };
    const producao = { titularParaJob: jest.fn().mockResolvedValue('titular'), buscarProducoesRecentes: jest.fn().mockResolvedValue([]) };
    const alertas = { criarQuedasProducao: jest.fn().mockResolvedValue(0) };
    return { ia, producao, alertas, service: new AlertaProducaoService(ia as any, producao as any, alertas as any) };
  };

  it('trata lista vazia da IA como resposta definitiva', async () => {
    const { service, ia, producao, alertas } = montar();
    ia.consultar.mockResolvedValue({ quedas: [] });
    await service.verificarQuedaProducao('fazenda');
    expect(ia.consultar).toHaveBeenCalledWith(expect.objectContaining({ rota: '/quedas/fazenda', usuario: 'titular' }));
    expect(producao.buscarProducoesRecentes).not.toHaveBeenCalled();
    expect(alertas.criarQuedasProducao).toHaveBeenCalledWith('fazenda', [], expect.any(String), 'titular');
  });

  it('usa o solicitante manual e recorre às ordenhas quando a IA está indisponível', async () => {
    const { service, ia, producao } = montar();
    ia.consultar.mockRejectedValue(new ServiceUnavailableException());
    await service.verificarQuedaProducao('fazenda', 'solicitante');
    expect(ia.consultar).toHaveBeenCalledWith(expect.objectContaining({ usuario: 'solicitante' }));
    expect(producao.titularParaJob).not.toHaveBeenCalled();
    expect(producao.buscarProducoesRecentes).toHaveBeenCalledTimes(1);
  });

  it('usa somente o cálculo local no job sem titular', async () => {
    const { service, ia, producao } = montar();
    producao.titularParaJob.mockResolvedValue(null);
    await service.verificarQuedaProducao('fazenda');
    expect(ia.consultar).not.toHaveBeenCalled();
    expect(producao.buscarProducoesRecentes).toHaveBeenCalledTimes(1);
  });

  it.each([new ForbiddenException(), new BadGatewayException()])('propaga recusa ou resposta inválida', async erro => {
    const { service, ia, producao, alertas } = montar();
    ia.consultar.mockRejectedValue(erro);
    await expect(service.verificarQuedaProducao('fazenda')).rejects.toBe(erro);
    expect(producao.buscarProducoesRecentes).not.toHaveBeenCalled();
    expect(alertas.criarQuedasProducao).not.toHaveBeenCalled();
  });
});
