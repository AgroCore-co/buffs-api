import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { LactacaoRepositoryDrizzle } from './lactacao.repository.drizzle';

describe('LactacaoRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: LactacaoRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idCicloLactacao: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new LactacaoRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idCicloLactacao quando enviado', async () => {
    await repo.criar({ idBufala: 'b', idPropriedade: 'p', dtParto: '2025-01-01', padraoDias: 305, id: CLIENT_ID });
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idCicloLactacao: CLIENT_ID }));
  });

  it('nao envia idCicloLactacao quando id ausente (servidor gera)', async () => {
    await repo.criar({ idBufala: 'b', idPropriedade: 'p', dtParto: '2025-01-01', padraoDias: 305 });
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idCicloLactacao');
  });
});
