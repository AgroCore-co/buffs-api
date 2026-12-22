import { PgDialect } from 'drizzle-orm/pg-core';
import { DashboardRepositoryDrizzle } from './dashboard.repository.drizzle';

describe('DashboardRepositoryDrizzle - registros ativos', () => {
  it('filtra ciclos removidos e animais incompatíveis da contagem de lactação', async () => {
    const where = jest.fn().mockResolvedValue([]);
    const db = { query: { ciclolactacao: { findMany: jest.fn().mockResolvedValue([]) } }, select: () => ({ from: () => ({ innerJoin: () => ({ where }) }) }) };
    const repo = new DashboardRepositoryDrizzle({ db } as any, { logError: jest.fn() } as any);
    await repo.buscarBufalasLactando('propriedade');
    expect(where).toHaveBeenCalled();
    const query = new PgDialect().sqlToQuery(where.mock.calls[0][0]);
    expect(query.sql).toContain('deleted_at');
    expect(query.sql).toContain('sexo');
    expect(query.sql).toContain('status');
    expect(query.params).toEqual(expect.arrayContaining(['propriedade', 'F', true, 'Em Lactação']));
  });

  it('exclui animais e reproduções removidos das estatísticas', async () => {
    const animais = jest.fn().mockResolvedValue([]);
    const reproducoes = jest.fn().mockResolvedValue([]);
    const repo = new DashboardRepositoryDrizzle({ db: { query: { bufalo: { findMany: animais }, dadosreproducao: { findMany: reproducoes } } } } as any, { logError: jest.fn() } as any);
    await repo.buscarBufalosComRaca('propriedade');
    await repo.buscarReproducoes('propriedade');
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(animais.mock.calls[0][0].where).sql).toContain('deleted_at');
    expect(dialect.sqlToQuery(reproducoes.mock.calls[0][0].where).sql).toContain('deleted_at');
  });

  it('não soma ordenhas excluídas nem inclui ciclos removidos', async () => {
    const groupBy = jest.fn().mockResolvedValue([]);
    const where = jest.fn().mockReturnValue({ groupBy });
    const leftJoin = jest.fn().mockReturnValue({ where });
    const db = { select: () => ({ from: () => ({ innerJoin: () => ({ leftJoin }) }) }) };
    const repo = new DashboardRepositoryDrizzle({ db } as any, { logError: jest.fn() } as any);
    await repo.buscarCiclosLactacaoCompletos('propriedade', 2025);
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(leftJoin.mock.calls[0][1]).sql).toContain('deleted_at');
    expect(dialect.sqlToQuery(where.mock.calls[0][0]).sql).toContain('deleted_at');
  });
});
