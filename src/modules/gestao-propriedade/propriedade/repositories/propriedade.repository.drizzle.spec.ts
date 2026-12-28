import { PgDialect } from 'drizzle-orm/pg-core';
import { PropriedadeRepositoryDrizzle } from './propriedade.repository.drizzle';

describe('Remoção de propriedade preserva vínculos históricos', () => {
  it('marca exclusão lógica sem precisar de DELETE no banco', async () => {
    const where = jest.fn().mockResolvedValue([]);
    const set = jest.fn().mockReturnValue({ where });
    const excluir = jest.fn();
    const repo = new PropriedadeRepositoryDrizzle({ db: { update: () => ({ set }), delete: excluir } } as any, {} as any);
    await repo.remover('propriedade');
    expect(excluir).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith({ deletedAt: expect.any(String), updatedAt: expect.any(String) });
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0])).toMatchObject({
      sql: expect.stringContaining('"propriedade"."deleted_at" is null'),
      params: ['propriedade'],
    });
  });

  it('omite propriedades removidas das listagens por vínculo de funcionário', async () => {
    const where = jest.fn().mockResolvedValue([]);
    const db = { select: () => ({ from: () => ({ innerJoin: () => ({ where }) }) }) };
    const repo = new PropriedadeRepositoryDrizzle({ db } as any, {} as any);
    await repo.buscarPropriedadesComoFuncionario('funcionario');
    expect(new PgDialect().sqlToQuery(where.mock.calls[0][0]).sql).toContain('"propriedade"."deleted_at" is null');
  });
});
