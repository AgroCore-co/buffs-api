import { BufaloScheduler } from './bufalo.scheduler';

describe('Agendamento de maturidade por propriedade', () => {
  it('percorre todas as páginas, usa um lock por propriedade e respeita o escopo das gravações', async () => {
    const repositorio = {
      listarPropriedadesAtivasParaMaturidade: jest.fn().mockResolvedValue([{ id: 'fazenda-a' }, { id: 'fazenda-b' }]),
      paginaParaMaturidade: jest.fn()
        .mockResolvedValueOnce([{ idBufalo: 'a1' }])
        .mockResolvedValueOnce([{ idBufalo: 'a2' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ idBufalo: 'b1' }])
        .mockResolvedValueOnce([]),
    };
    const maturidade = { atualizarMaturidadeSeNecessario: jest.fn().mockResolvedValue(1) };
    const cliente = {
      query: jest.fn().mockImplementation((sql: string) => Promise.resolve({
        rows: [sql.includes('try_advisory') ? { adquirido: true } : { liberado: true }],
      })),
      release: jest.fn(),
    };
    const database = {
      getPool: () => ({ connect: () => cliente }),
      executarJobNaPropriedade: jest.fn((_id: string, executar: () => Promise<unknown>) => executar()),
    };
    const scheduler = new BufaloScheduler(repositorio as any, maturidade as any, database as any);
    await scheduler.handleMaturityUpdate();
    expect(repositorio.paginaParaMaturidade.mock.calls).toEqual([
      ['fazenda-a', undefined], ['fazenda-a', 'a1'], ['fazenda-a', 'a2'], ['fazenda-b', undefined], ['fazenda-b', 'b1'],
    ]);
    expect(maturidade.atualizarMaturidadeSeNecessario.mock.calls).toEqual([
      [[{ idBufalo: 'a1' }], 'fazenda-a'], [[{ idBufalo: 'a2' }], 'fazenda-a'], [[{ idBufalo: 'b1' }], 'fazenda-b'],
    ]);
    expect(cliente.query.mock.calls.map(([, args]) => args)).toEqual([
      ['maturidade:fazenda-a'], ['maturidade:fazenda-a'], ['maturidade:fazenda-b'], ['maturidade:fazenda-b'],
    ]);
    expect(cliente.release).toHaveBeenCalledTimes(2);
    expect(database.executarJobNaPropriedade.mock.calls.map(([id]) => id))
      .toEqual(['fazenda-a', 'fazenda-b']);
  });

  it('não processa propriedade quando outra instância segura o lock', async () => {
    const repositorio = {
      listarPropriedadesAtivasParaMaturidade: jest.fn().mockResolvedValue([{ id: 'fazenda-a' }]),
      paginaParaMaturidade: jest.fn(),
    };
    const cliente = { query: jest.fn().mockResolvedValue({ rows: [{ adquirido: false }] }), release: jest.fn() };
    const database = { getPool: () => ({ connect: () => cliente }) };
    await new BufaloScheduler(repositorio as any, {} as any, database as any).handleMaturityUpdate();
    expect(repositorio.paginaParaMaturidade).not.toHaveBeenCalled();
    expect(cliente.query).toHaveBeenCalledTimes(1);
    expect(cliente.release).toHaveBeenCalledWith(false);
  });
});
