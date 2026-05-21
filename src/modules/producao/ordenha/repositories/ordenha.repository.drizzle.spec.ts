import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { OrdenhaRepositoryDrizzle } from './ordenha.repository.drizzle';

describe('OrdenhaRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: OrdenhaRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idLact: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    // OrdenhaRepositoryDrizzle injeta DatabaseService como `db` e usa this.db.db
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new OrdenhaRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idLact quando enviado', async () => {
    await repo.criar({ idBufala: 'b', idPropriedade: 'p', idCicloLactacao: 'c', dtOrdenha: '2025-01-01', id: CLIENT_ID } as any, 'user-1');
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idLact: CLIENT_ID }));
  });

  it('nao envia idLact quando id ausente (servidor gera)', async () => {
    await repo.criar({ idBufala: 'b', idPropriedade: 'p', idCicloLactacao: 'c', dtOrdenha: '2025-01-01' } as any, 'user-1');
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idLact');
  });
});
