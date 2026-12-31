import { PgDialect } from 'drizzle-orm/pg-core';
import { PropriedadeRepositoryDrizzle } from './propriedade.repository.drizzle';

describe('Remoção de propriedade preserva vínculos históricos', () => {
  it('usa a função de exclusão lógica com o identificador parametrizado', async () => {
    const execute = jest.fn().mockResolvedValue([]);
    const repo = new PropriedadeRepositoryDrizzle({ db: { execute } } as any, {} as any);
    await repo.remover('propriedade');
    expect(execute).toHaveBeenCalledTimes(1);
    expect(new PgDialect().sqlToQuery(execute.mock.calls[0][0])).toMatchObject({
      sql: 'SELECT buffs_remover_propriedade($1::uuid)',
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
