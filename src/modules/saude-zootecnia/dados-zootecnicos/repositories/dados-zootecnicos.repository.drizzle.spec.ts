import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DadosZootecnicosRepositoryDrizzle } from './dados-zootecnicos.repository.drizzle';

describe('DadosZootecnicosRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: DadosZootecnicosRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idZootec: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new DadosZootecnicosRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idZootec quando enviado', async () => {
    await repo.createFromDto({ tipoPesagem: 'mensal', id: CLIENT_ID } as any, 'bufalo-1', 'user-1');
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idZootec: CLIENT_ID }));
  });

  it('nao envia idZootec quando id ausente (servidor gera)', async () => {
    await repo.createFromDto({ tipoPesagem: 'mensal' } as any, 'bufalo-1', 'user-1');
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idZootec');
  });
});
