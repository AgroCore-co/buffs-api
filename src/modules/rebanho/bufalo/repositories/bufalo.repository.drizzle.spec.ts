import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BufaloRepositoryDrizzle } from './bufalo.repository.drizzle';

import { BrincoEmUsoException } from '../brinco-em-uso.exception';

describe('BufaloRepositoryDrizzle - id do cliente', () => {
  const CLIENT_ID = '11111111-1111-4111-8111-111111111111';
  let repo: BufaloRepositoryDrizzle;
  let valuesMock: jest.Mock;

  beforeEach(() => {
    const returningMock = jest.fn<any>().mockResolvedValue([{ idBufalo: 'gerado' }]);
    valuesMock = jest.fn<any>().mockReturnValue({ returning: returningMock });
    const insertMock = jest.fn<any>().mockReturnValue({ values: valuesMock });
    const databaseService = { db: { insert: insertMock } } as any;
    repo = new BufaloRepositoryDrizzle(databaseService);
  });

  it('usa o id do cliente como idBufalo quando enviado', async () => {
    await repo.create({ nome: 'B', sexo: 'F', id: CLIENT_ID });
    expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ idBufalo: CLIENT_ID }));
  });

  it('nao envia idBufalo quando id ausente (servidor gera)', async () => {
    await repo.create({ nome: 'B', sexo: 'F' });
    expect(valuesMock.mock.calls[0][0]).not.toHaveProperty('idBufalo');
  });

  it('traduz a violação do índice de brinco para conflito de domínio', async () => {
    const error = new Error('Drizzle', { cause: { code: '23505', constraint: 'ux_bufalo_brinco_propriedade_ativo' } });
    valuesMock.mockReturnValue({ returning: jest.fn<any>().mockRejectedValue(error) });
    await expect(repo.create({ nome: 'B', brinco: 'ABC-1' })).rejects.toThrow(BrincoEmUsoException);
  });
});
