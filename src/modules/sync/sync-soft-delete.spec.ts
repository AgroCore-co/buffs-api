import { BufaloRepositoryDrizzle } from '../rebanho/bufalo/repositories/bufalo.repository.drizzle';
import { GrupoRepositoryDrizzle } from '../rebanho/grupo/repositories/grupo.repository.drizzle';
import { RacaRepositoryDrizzle } from '../rebanho/raca/repositories/raca.repository.drizzle';
import { LoteRepositoryDrizzle } from '../gestao-propriedade/lote/repositories/lote.repository.drizzle';
import { LactacaoRepositoryDrizzle } from '../producao/lactacao/repositories/lactacao.repository.drizzle';
import { OrdenhaRepositoryDrizzle } from '../producao/ordenha/repositories/ordenha.repository.drizzle';
import { CoberturaRepositoryDrizzle } from '../reproducao/cobertura/repositories/cobertura.repository.drizzle';
import { MaterialGeneticoRepositoryDrizzle } from '../reproducao/material-genetico/repositories/material-genetico.repository.drizzle';
import { DadosSanitariosRepositoryDrizzle } from '../saude-zootecnia/dados-sanitarios/repositories/dados-sanitarios.repository.drizzle';
import { DadosZootecnicosRepositoryDrizzle } from '../saude-zootecnia/dados-zootecnicos/repositories/dados-zootecnicos.repository.drizzle';
import { MedicamentosRepositoryDrizzle } from '../saude-zootecnia/medicamentos/repositories/medicamentos.repository.drizzle';

const repositories = [
  [BufaloRepositoryDrizzle, 'softDelete', 'restore'],
  [GrupoRepositoryDrizzle, 'softDelete', 'restore'],
  [RacaRepositoryDrizzle, 'softDelete', 'restore'],
  [LoteRepositoryDrizzle, 'remover'],
  [LactacaoRepositoryDrizzle, 'softDelete', 'restaurar'],
  [OrdenhaRepositoryDrizzle, 'softDelete', 'restaurar'],
  [CoberturaRepositoryDrizzle, 'softDelete', 'restore'],
  [MaterialGeneticoRepositoryDrizzle, 'softDelete', 'restore'],
  [DadosSanitariosRepositoryDrizzle, 'softDelete', 'restore'],
  [DadosZootecnicosRepositoryDrizzle, 'softDelete', 'restore'],
  [MedicamentosRepositoryDrizzle, 'softDelete', 'restore'],
] as Array<[new (...args: any[]) => any, string, string?]>;

describe('Sincronização incremental de exclusões e restaurações', () => {
  it.each(repositories.map(([repository, remove, restore]) => [repository.name, repository, remove, restore ?? ''] as const))(
    '%s atualiza o cursor ao remover e restaurar', async (_nome, Repository, remove, restore) => {
    const result = Object.assign(Promise.resolve([{}]), { returning: jest.fn().mockResolvedValue([{}]) });
    const set = jest.fn().mockReturnValue({ where: jest.fn().mockReturnValue(result) });
    const select = () => ({ from: () => ({ where: () => ({}) }) });
    const db = { select, update: jest.fn().mockReturnValue({ set }) };
    const repo: any = new (Repository as any)({ db });
    for (const method of [remove, restore]) {
      if (!method) continue;
      const escopo = Repository === DadosZootecnicosRepositoryDrizzle ? [['fazenda']] : [];
      await repo[method]('11111111-1111-4111-8111-111111111111', ...escopo);
      expect(set).toHaveBeenLastCalledWith(expect.objectContaining({ updatedAt: expect.anything() }));
    }
    },
  );

  it.each([
    ['grupo', GrupoRepositoryDrizzle, 'update'],
    ['lote', LoteRepositoryDrizzle, 'atualizar'],
    ['pesagem', DadosZootecnicosRepositoryDrizzle, 'updateFromDto'],
    ['material genético', MaterialGeneticoRepositoryDrizzle, 'updateFromDto'],
  ])('atualiza o cursor ao editar %s', async (_nome, Repository, method) => {
    const set = jest.fn().mockReturnValue({ where: () => ({ returning: async () => [{}] }) });
    const select = () => ({ from: () => ({ where: () => ({}) }) });
    const repo: any = new (Repository as any)({ db: { select, update: () => ({ set }) } });
    const escopo = Repository === DadosZootecnicosRepositoryDrizzle ? [['fazenda']] : [];
    await repo[method as string]('id', {}, ...escopo);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ updatedAt: expect.anything() }));
  });
});
