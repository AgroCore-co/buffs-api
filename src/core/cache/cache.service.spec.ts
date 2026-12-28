import { CacheService } from './cache.service';

describe('Cache de dados por escopo', () => {
  it('mantém os contadores de importação independentes e preserva zero em cache', async () => {
    const valores = new Map<string, unknown>();
    const store = {
      get: async (key: string) => valores.get(key),
      set: async (key: string, valor: unknown) => valores.set(key, valor),
    };
    const logger = { debug: jest.fn(), warn: jest.fn() };
    const cache = new CacheService(store as any, logger as any);
    const a = 'data-ingestion:rate:fazenda-a';
    const b = 'data-ingestion:rate:fazenda-b';
    expect(await Promise.all([cache.increment(a, 60), cache.increment(a, 60), cache.increment(b, 60)])).toEqual([1, 2, 1]);

    await cache.set('contador:fazenda-a', 0);
    const consulta = jest.fn();
    await expect(cache.getOrSet('contador:fazenda-a', consulta)).resolves.toBe(0);
    expect(consulta).not.toHaveBeenCalled();
  });

  it('não repete a consulta quando a fonte falha', async () => {
    const cache = new CacheService({ get: async () => undefined } as any, { debug: jest.fn() } as any);
    const consulta = jest.fn().mockRejectedValue(new Error('Falha na fonte'));
    await expect(cache.getOrSet('fazenda-a', consulta)).rejects.toThrow('Falha na fonte');
    expect(consulta).toHaveBeenCalledTimes(1);
  });
});
