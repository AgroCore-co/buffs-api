import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DadosSanitariosRepositoryDrizzle } from './dados-sanitarios.repository.drizzle';

describe('DadosSanitariosRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: DadosSanitariosRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idSanit: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new DadosSanitariosRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idSanit quando enviado', async () => {
    await repo.create({ idBufalo: 'b', idMedicao: 'm', dtAplicacao: '2025-01-01', id: CLIENT_ID } as any, 'user-1');
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idSanit: CLIENT_ID }));
  });

  it('nao envia idSanit quando id ausente (servidor gera)', async () => {
    await repo.create({ idBufalo: 'b', idMedicao: 'm', dtAplicacao: '2025-01-01' } as any, 'user-1');
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idSanit');
  });
});
