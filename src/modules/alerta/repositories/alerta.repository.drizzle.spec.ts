import { drizzle } from 'drizzle-orm/node-postgres';
import { bufalo } from '../../../database/schema';
import { PgDialect } from 'drizzle-orm/pg-core';
import { AlertaRepositoryDrizzle } from './alerta.repository.drizzle';

describe('AlertaRepositoryDrizzle - escopo das listagens', () => {
  it('aplica filtro por propriedade na lista e na contagem, inclusive para escopo vazio', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const where = jest.fn().mockResolvedValue([{ count: 0 }]);
    const builder = drizzle.mock();
    const db = { query: { alertas: { findMany } }, select: (colunas: any) => ({
      from: (tabela: any) => tabela === bufalo ? builder.select(colunas).from(bufalo) : ({ where }),
    }) };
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

  it('registra exclusão lógica e atualiza o cursor de sincronização', async () => {
    const where = jest.fn().mockReturnValue({ returning: jest.fn().mockResolvedValue([{ id: 'alerta' }]) });
    const set = jest.fn().mockReturnValue({ where });
    const repo = new AlertaRepositoryDrizzle({ db: { update: () => ({ set }), select: drizzle.mock().select.bind(drizzle.mock()) } } as any, { logError: jest.fn() } as any);
    const resultado = await repo.remove('alerta', ['fazenda-a']);
    expect(resultado.error).toBeNull();
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ deletedAt: expect.anything(), updatedAt: expect.anything() }));
  });

  it('pesquisa duplicatas somente na propriedade do evento', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const repo = new AlertaRepositoryDrizzle({ db: { query: { alertas: { findMany } } } } as any, { logError: jest.fn() } as any);
    await (repo as any).findExisting('PARTO', 'evento', undefined, 'MANEJO', 'propriedade');
    const query = new PgDialect().sqlToQuery(findMany.mock.calls[0][0].where);
    expect(query.params).toContain('propriedade');
    expect(query.sql).toContain('deleted_at');
  });
});
