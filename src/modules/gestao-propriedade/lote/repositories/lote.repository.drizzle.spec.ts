import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { LoteRepositoryDrizzle } from './lote.repository.drizzle';

describe('LoteRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: LoteRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idLote: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new LoteRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idLote quando enviado', async () => {
    await repo.criar({ nomeLote: 'L', idPropriedade: 'p', id: CLIENT_ID } as any);
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idLote: CLIENT_ID }));
  });

  it('nao envia idLote quando id ausente (servidor gera)', async () => {
    await repo.criar({ nomeLote: 'L', idPropriedade: 'p' } as any);
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idLote');
  });
});
