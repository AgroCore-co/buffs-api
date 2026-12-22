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

describe('CoberturaRepositoryDrizzle - registro de parto', () => {
  it('grava a conclusão e o ciclo na mesma transação com previsão de secagem', async () => {
    const set = jest.fn<any>().mockReturnValue({ where: () => ({ returning: async () => [{ idReproducao: 'r', status: 'Concluída' }] }) });
    const values = jest.fn<any>().mockReturnValue({ returning: async () => [{ idCicloLactacao: 'c' }] });
    const tx = { update: () => ({ set }), insert: () => ({ values }) };
    const transaction = jest.fn<any>().mockImplementation((fn: any) => fn(tx));
    const repo = new CoberturaRepositoryDrizzle({ db: { transaction } } as any);
    const result = await (repo as any).registrarParto('r', 'Normal', {
      idBufala: 'b', idPropriedade: 'p', dtParto: '2025-01-01', padraoDias: 305,
      dtSecagemPrevista: '2025-11-02', status: 'Em Lactação',
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(result.cicloLactacao.idCicloLactacao).toBe('c');
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ dtSecagemPrevista: '2025-11-02', status: 'Em Lactação' }));
  });

  it('propaga falha da criação do ciclo na transação', async () => {
    const tx = {
      update: () => ({ set: () => ({ where: () => ({ returning: async () => [{ idReproducao: 'r' }] }) }) }),
      insert: () => ({ values: () => ({ returning: async () => { throw new Error('falha no ciclo'); } }) }),
    };
    const transaction = jest.fn<any>().mockImplementation((fn: any) => fn(tx));
    const repo = new CoberturaRepositoryDrizzle({ db: { transaction } } as any);
    await expect((repo as any).registrarParto('r', 'Normal', { idBufala: 'b' })).rejects.toThrow('falha no ciclo');
  });

  it('não cria outro ciclo se a cobertura deixou de estar confirmada', async () => {
    const insert = jest.fn();
    const tx = { update: () => ({ set: () => ({ where: () => ({ returning: async () => [] }) }) }), insert };
    const transaction = jest.fn<any>().mockImplementation((fn: any) => fn(tx));
    const repo = new CoberturaRepositoryDrizzle({ db: { transaction } } as any);
    await expect(repo.registrarParto('r', 'Normal', { dtParto: '2025-01-01', padraoDias: 305 })).rejects.toThrow();
    expect(insert).not.toHaveBeenCalled();
  });
});
