import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../database/schema';
import * as relations from '../../database/relations';
import { DadosSanitariosRepositoryDrizzle } from './dados-sanitarios/repositories';
import { MedicamentosRepositoryDrizzle } from './medicamentos/repositories';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('isolamento de listagens sanitárias no PostgreSQL', () => {
  let admin: Pool;
  let pool: Pool;
  let sanitarios: DadosSanitariosRepositoryDrizzle;
  let medicamentos: MedicamentosRepositoryDrizzle;
  const namespace = `teste_tenant_${randomUUID().replace(/-/g, '')}`;
  const propA = randomUUID(), propB = randomUUID(), animalA = randomUUID(), animalB = randomUUID();
  const medA = randomUUID(), medB = randomUUID(), sanA = randomUUID(), sanB = randomUUID(), removidoB = randomUUID(), inconsistente = randomUUID();

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${namespace}"`);
    pool = new Pool({ connectionString: url, options: `-c search_path=${namespace}` });
    await pool.query(`CREATE TABLE bufalo (id_bufalo uuid PRIMARY KEY, id_propriedade uuid, nome varchar, brinco varchar, deleted_at timestamptz);
      CREATE TABLE medicacoes (id_medicacao uuid PRIMARY KEY, tipo_tratamento varchar, medicacao varchar, descricao varchar, id_propriedade uuid, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz);
      CREATE TABLE dadossanitarios (id_sanit uuid PRIMARY KEY, id_bufalo uuid, id_usuario uuid, id_medicao uuid, dt_aplicacao timestamptz, dosagem numeric, unidade_medida varchar, doenca varchar, necessita_retorno boolean, dt_retorno timestamptz, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz, observacao varchar)`);
    await pool.query('INSERT INTO bufalo (id_bufalo,id_propriedade,nome) VALUES ($1,$2,$3),($4,$5,$6)', [animalA, propA, 'A', animalB, propB, 'B']);
    await pool.query('INSERT INTO medicacoes (id_medicacao,id_propriedade,medicacao) VALUES ($1,$2,$3),($4,$5,$6)', [medA, propA, 'A', medB, propB, 'B']);
    await pool.query('INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao,dt_aplicacao,deleted_at) VALUES ($1,$2,$3,now(),null),($4,$5,$6,now(),null),($7,$5,$6,now(),now())', [sanA, animalA, medA, sanB, animalB, medB, removidoB]);
    await pool.query('INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao,dt_aplicacao) VALUES ($1,$2,$3,now())', [inconsistente, animalA, medB]);
    const db = drizzle(pool, { schema: { ...schema, ...relations } });
    sanitarios = new DadosSanitariosRepositoryDrizzle({ db } as any);
    medicamentos = new MedicamentosRepositoryDrizzle({ db } as any);
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`); await admin.end(); }
  });
  it('isola medicações ativas e históricas por propriedade', async () => {
    expect((await medicamentos.findAll([propA])).map(x => x.idMedicacao)).toEqual([medA]);
    expect((await medicamentos.findAllWithDeleted([propB])).map(x => x.idMedicacao)).toEqual([medB]);
    expect(await medicamentos.findAll([])).toEqual([]);
  });
  it('isola registros e contagem, inclusive removidos', async () => {
    const resultA = await sanitarios.findAll(10, 0, [propA]);
    const resultB = await sanitarios.findAll(10, 0, [propB]);
    expect(await sanitarios.findById(inconsistente)).toBeNull();
    expect((await sanitarios.findAllWithDeleted([propA])).map(x => x.idSanit)).toEqual([sanA]);
    expect(resultA.total).toBe(1);
    expect(resultA.data.map(x => x.idSanit)).toEqual([sanA]);
    expect(resultB.total).toBe(1);
    expect(resultB.data.map(x => x.idSanit)).toEqual([sanB]);
    expect((await sanitarios.findAllWithDeleted([propB])).map(x => x.idSanit).sort()).toEqual([sanB, removidoB].sort());
    expect(await sanitarios.findAll(10, 0, [])).toEqual({ data: [], total: 0 });
  });
});
