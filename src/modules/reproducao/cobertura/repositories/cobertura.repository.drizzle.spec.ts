import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CoberturaRepositoryDrizzle } from './cobertura.repository.drizzle';

describe('CoberturaRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: CoberturaRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idReproducao: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new CoberturaRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idReproducao quando enviado', async () => {
    await repo.create({ idBufala: 'b', idPropriedade: 'p', tipoInseminacao: 'IA', dtEvento: '2025-01-01', id: CLIENT_ID });
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idReproducao: CLIENT_ID }));
  });

  it('nao envia idReproducao quando id ausente (servidor gera)', async () => {
    await repo.create({ idBufala: 'b', idPropriedade: 'p', tipoInseminacao: 'IA', dtEvento: '2025-01-01' });
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idReproducao');
  });
});
