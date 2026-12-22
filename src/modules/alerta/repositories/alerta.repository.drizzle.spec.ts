import { PgDialect } from 'drizzle-orm/pg-core';
import { AlertaRepositoryDrizzle } from './alerta.repository.drizzle';

describe('AlertaRepositoryDrizzle - escopo das listagens', () => {
  it('aplica filtro por propriedade na lista e na contagem, inclusive para escopo vazio', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const where = jest.fn().mockResolvedValue([{ count: 0 }]);
    const db = { query: { alertas: { findMany } }, select: () => ({ from: () => ({ where }) }) };
    const repo = new AlertaRepositoryDrizzle({ db } as any, { logError: jest.fn() } as any);
    const dialect = new PgDialect();
    await repo.findAll({ propriedades: ['prop-a'], limit: 10, offset: 0 });
    await repo.countAll({ propriedades: ['prop-a'] });
    const lista = dialect.sqlToQuery(findMany.mock.calls[0][0].where);
    const contagem = dialect.sqlToQuery(where.mock.calls[0][0]);
    expect(lista.params).toContain('prop-a');
    expect(contagem.params).toContain('prop-a');
    expect(lista.sql).toContain('id_propriedade');
    expect(contagem.sql).toContain('id_propriedade');
    await repo.findAll({ propriedades: [], limit: 10, offset: 0 });
    expect(dialect.sqlToQuery(findMany.mock.calls[1][0].where).sql).toContain('false');
  });
});
