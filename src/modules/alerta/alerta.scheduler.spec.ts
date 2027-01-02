import { ForbiddenException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AlertasScheduler } from './alerta.scheduler';
import { AlertaProducaoService } from './services/alerta-producao.service';

describe('Job de quedas das 4h', () => {
  afterEach(() => jest.restoreAllMocks());

  it('consome duas falhas por execução, visita todas as propriedades e mantém a verificação manual independente', async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const propriedades = ['a', 'b', 'c', 'd', 'e'];
    const sql = {
      query: jest.fn().mockResolvedValue({ rows: [{ adquirido: true, liberado: true }] }),
      release: jest.fn(),
    };
    const db = {
      getPool: () => ({ connect: async () => sql }),
      executarJobNaPropriedade: jest.fn((_id: string, executar: () => Promise<number>) => executar()),
      listarPropriedadesParaJobs: async () => propriedades.map(id => ({ id, nome: id })),
    };
    const ia = { consultar: jest.fn()
      .mockRejectedValueOnce(new ServiceUnavailableException())
      .mockResolvedValueOnce({ quedas: [] })
      .mockRejectedValueOnce(new ServiceUnavailableException())
      .mockResolvedValue({ quedas: [] }) };
    const producao = {
      titularParaJob: jest.fn().mockResolvedValue('titular'),
      buscarProducoesRecentes: jest.fn().mockResolvedValue([]),
    };
    const alertas = { criarQuedasProducao: jest.fn().mockResolvedValue(0) };
    const service = new AlertaProducaoService(ia as any, producao as any, alertas as any);
    const scheduler = new AlertasScheduler({} as any, {} as any, service, {} as any, {} as any, db as any);

    await scheduler.verificarQuedaProducao();
    expect(db.executarJobNaPropriedade.mock.calls.map(([id]) => id)).toEqual(propriedades);
    expect(ia.consultar.mock.calls.map(([consulta]) => consulta.propriedade)).toEqual(['a', 'b', 'c']);
    expect(producao.titularParaJob.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c']);
    expect(producao.buscarProducoesRecentes.mock.calls.map(([id]) => id)).toEqual(['a', 'c', 'd', 'e']);
    expect(alertas.criarQuedasProducao.mock.calls.map(([id]) => id)).toEqual(propriedades);

    await service.verificarQuedaProducao('d', 'solicitante');
    expect(ia.consultar).toHaveBeenLastCalledWith(expect.objectContaining({ propriedade: 'd', usuario: 'solicitante' }));
    producao.buscarProducoesRecentes.mockClear();
    ia.consultar.mockClear();
    await scheduler.verificarQuedaProducao();
    expect(ia.consultar.mock.calls.map(([consulta]) => consulta.propriedade)).toEqual(propriedades);
    expect(producao.buscarProducoesRecentes).not.toHaveBeenCalled();
  });

  it('preserva a recusa de autorização sem consumir o limite de falhas', async () => {
    const ia = { consultar: jest.fn().mockRejectedValue(new ForbiddenException()) };
    const producao = {
      titularParaJob: jest.fn().mockResolvedValue('titular'),
      buscarProducoesRecentes: jest.fn(),
    };
    const alertas = { criarQuedasProducao: jest.fn() };
    const service = new AlertaProducaoService(ia as any, producao as any, alertas as any);
    const execucao = { falhasIa: 1 };
    await expect(service.verificarQuedaProducao('fazenda', undefined, execucao)).rejects.toThrow(ForbiddenException);
    expect(execucao.falhasIa).toBe(1);
    expect(producao.buscarProducoesRecentes).not.toHaveBeenCalled();
    expect(alertas.criarQuedasProducao).not.toHaveBeenCalled();
  });
});
