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
});
