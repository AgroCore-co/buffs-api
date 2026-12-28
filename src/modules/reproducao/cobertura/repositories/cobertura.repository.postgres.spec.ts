import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig } from 'drizzle-orm/pg-core';
import * as schema from '../../../../database/schema';
import * as relations from '../../../../database/relations';
import { BufaloRepositoryDrizzle } from '../../../rebanho/bufalo/repositories/bufalo.repository.drizzle';
import { MaterialGeneticoRepositoryDrizzle } from '../../material-genetico/repositories/material-genetico.repository.drizzle';
import { GenealogiaRepositoryDrizzle } from '../../genealogia/repositories';
import { GenealogiaService } from '../../genealogia/genealogia.service';
import { CoberturaRepositoryDrizzle } from './cobertura.repository.drizzle';

const databaseUrl = process.env.BUFFS_TEST_DATABASE_URL;
const postgresDescribe = databaseUrl ? describe : describe.skip;

postgresDescribe('registro de parto com PostgreSQL isolado', () => {
  let admin: Pool;
  let pool: Pool;
  let repo: CoberturaRepositoryDrizzle;
  let rebanho: BufaloRepositoryDrizzle;
  let material: MaterialGeneticoRepositoryDrizzle;
  let genealogia: GenealogiaService;
  const namespace = `teste_parto_${randomUUID().replace(/-/g, '')}`;
  const id = '11111111-1111-4111-8111-111111111111';
  const ciclo = { dtParto: '2025-01-01', padraoDias: 305, status: 'Em Lactação' };

  beforeAll(async () => {
    admin = new Pool({ connectionString: databaseUrl });
    await admin.query(`CREATE SCHEMA "${namespace}"`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${namespace}` });
    await pool.query(`CREATE TABLE dadosreproducao (
      id_reproducao uuid PRIMARY KEY, id_ovulo uuid, id_semen uuid, id_bufala uuid, id_bufalo uuid,
      tipo_inseminacao varchar(50), status varchar(20), tipo_parto varchar(20), dt_evento timestamptz NOT NULL,
      ocorrencia varchar(255), id_propriedade uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), deleted_at timestamptz
    )`);
    await pool.query(`CREATE TABLE ciclolactacao (
      id_ciclo_lactacao uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_bufala uuid, dt_parto timestamptz NOT NULL,
      padrao_dias integer NOT NULL CHECK (padrao_dias > 0), dt_secagem_prevista timestamptz, dt_secagem_real timestamptz,
      status varchar(20), observacao text, id_propriedade uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), deleted_at timestamptz
    )`);
    for (const tabela of [schema.bufalo, schema.grupo, schema.materialgenetico, schema.raca]) {
      const { name, columns } = getTableConfig(tabela);
      const ddl = columns.map(column => '"' + column.name + '" ' + column.getSQLType()).join(', ');
      await pool.query('CREATE TABLE "' + name + '" (' + ddl + ')');
    }
    const db = { db: drizzle(pool, { schema: { ...schema, ...relations } }) } as any;
    repo = new CoberturaRepositoryDrizzle(db);
    rebanho = new BufaloRepositoryDrizzle(db);
    material = new MaterialGeneticoRepositoryDrizzle(db);
    genealogia = new GenealogiaService(new GenealogiaRepositoryDrizzle(db), {
      getUserId: async () => 'usuario-com-acesso-a-ambas',
      validatePropriedadeAccess: async () => undefined,
    } as any);

  });

  beforeEach(async () => {
    await pool.query('TRUNCATE ciclolactacao, dadosreproducao');
    await pool.query('INSERT INTO dadosreproducao (id_reproducao, status, dt_evento) VALUES ($1, $2, now())', [id, 'Confirmada']);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`);
      await admin.end();
    }
  });

  it('confirma cobertura e cria ciclo na mesma operação', async () => {
    await repo.registrarParto(id, 'Normal', ciclo);
    const cobertura = await pool.query('SELECT status, tipo_parto FROM dadosreproducao WHERE id_reproducao = $1', [id]);
    const ciclos = await pool.query('SELECT status FROM ciclolactacao');
    expect(cobertura.rows[0]).toEqual({ status: 'Concluída', tipo_parto: 'Normal' });
    expect(ciclos.rows).toEqual([{ status: 'Em Lactação' }]);
  });

  it('desfaz a conclusão se a inserção do ciclo falhar', async () => {
    await expect(repo.registrarParto(id, 'Normal', { ...ciclo, padraoDias: 0 })).rejects.toThrow();
    const cobertura = await pool.query('SELECT status, tipo_parto FROM dadosreproducao WHERE id_reproducao = $1', [id]);
    const ciclos = await pool.query('SELECT count(*)::integer AS total FROM ciclolactacao');
    expect(cobertura.rows[0]).toEqual({ status: 'Confirmada', tipo_parto: null });
    expect(ciclos.rows[0].total).toBe(0);
  });

  it('conclui uma única vez em requisições simultâneas', async () => {
    const resultados = await Promise.allSettled([repo.registrarParto(id, 'Normal', ciclo), repo.registrarParto(id, 'Normal', ciclo)]);
    expect(resultados.filter((resultado) => resultado.status === 'fulfilled')).toHaveLength(1);
    expect(resultados.filter((resultado) => resultado.status === 'rejected')).toHaveLength(1);
    const ciclos = await pool.query('SELECT count(*)::integer AS total FROM ciclolactacao');
    expect(ciclos.rows[0].total).toBe(1);
  });

  it('desfaz toda mudança de grupo se o lote contém animal de outra propriedade', async () => {
    const propA = randomUUID(), propB = randomUUID(), animalA = randomUUID(), animalB = randomUUID();
    const origem = randomUUID(), destino = randomUUID();
    await pool.query('INSERT INTO grupo (id_grupo,id_propriedade) VALUES ($1,$3),($2,$3)', [origem, destino, propA]);
    await pool.query('INSERT INTO bufalo (id_bufalo,id_propriedade,id_grupo) VALUES ($1,$3,$5),($2,$4,null)',
      [animalA, animalB, propA, propB, origem]);
    await expect(rebanho.alterarGrupoEmLote([animalA, animalB], destino, propA)).rejects.toThrow('Todos os búfalos');
    const persistido = await pool.query('SELECT id_grupo FROM bufalo WHERE id_bufalo = $1', [animalA]);
    expect(persistido.rows[0].id_grupo).toBe(origem);
    expect(await rebanho.alterarGrupoEmLote([animalA], destino, propA)).toMatchObject([{ idBufalo: animalA, idGrupo: destino }]);
  });

  it('exclui referências legadas de outras fazendas da genealogia, coberturas e materiais', async () => {
    const propA = randomUUID(), propB = randomUUID(), cria = randomUUID(), mae = randomUUID(), pai = randomUUID();
    const materialLocal = randomUUID(), materialInconsistente = randomUUID(), coberturaAlheia = randomUUID(), coberturaLocal = randomUUID();
    await pool.query('INSERT INTO bufalo (id_bufalo,id_propriedade,id_pai,id_mae,nome) VALUES ($1,$4,$3,$2,$6),($2,$4,null,null,$7),($3,$5,null,null,$8)',
      [cria, mae, pai, propA, propB, 'Cria', 'Mãe', 'Pai externo']);
    await pool.query('INSERT INTO materialgenetico (id_material,id_propriedade,id_bufalo_origem) VALUES ($1,$3,$4),($2,$3,$5)',
      [materialLocal, materialInconsistente, propA, mae, pai]);
    await pool.query('INSERT INTO dadosreproducao (id_reproducao,id_propriedade,id_bufala,id_semen,dt_evento) VALUES ($1,$3,$4,$5,now()),($2,$3,$4,$6,now())',
      [coberturaLocal, coberturaAlheia, propA, mae, materialLocal, materialInconsistente]);

    const arvore = await genealogia.buildTree(cria, 3, { sub: 'auth' });
    expect(arvore).toEqual({ id: cria, nome: 'Cria', mae: { id: mae, nome: 'Mãe' } });
    expect(await repo.findById(coberturaAlheia)).toBeNull();
    const coberturas = await repo.findByPropriedades([propA], 0, 10);
    expect(coberturas.total).toBe(1);
    expect(coberturas.data.map(cobertura => cobertura.idReproducao)).toEqual([coberturaLocal]);
    expect((await repo.findAllWithDeletedByPropriedades([propA])).map(item => item.idReproducao)).toEqual([coberturaLocal]);
    expect(await material.findById(materialInconsistente)).toBeNull();
    const materiais = await material.findByPropriedade(propA, 0, 10);
    expect(materiais.total).toBe(1);
    expect(materiais.data.map(item => item.idMaterial)).toEqual([materialLocal]);
  });
});
