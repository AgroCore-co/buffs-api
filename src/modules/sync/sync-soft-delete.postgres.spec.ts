import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { LactacaoRepositoryDrizzle } from '../producao/lactacao/repositories/lactacao.repository.drizzle';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('exclusão incremental com PostgreSQL isolado', () => {
  let admin: Pool;
  let pool: Pool;
  let repo: LactacaoRepositoryDrizzle;
  const schema = `teste_sync_${randomUUID().replace(/-/g, '')}`;
  const id = '11111111-1111-4111-8111-111111111111';

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await pool.query(`CREATE TABLE ciclolactacao (
      id_ciclo_lactacao uuid PRIMARY KEY, id_bufala uuid, dt_parto timestamptz NOT NULL, padrao_dias integer NOT NULL,
      dt_secagem_prevista timestamptz, dt_secagem_real timestamptz, status varchar(20), observacao text, id_propriedade uuid,
      created_at timestamptz DEFAULT now(), updated_at timestamptz, deleted_at timestamptz
    )`);
    await pool.query("INSERT INTO ciclolactacao (id_ciclo_lactacao, dt_parto, padrao_dias, updated_at) VALUES ($1, '2020-01-01', 305, '2020-01-01')", [id]);
    repo = new LactacaoRepositoryDrizzle({ db: drizzle(pool) } as any);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.end(); }
  });

  it('expõe exclusão e restauração em consultas incrementais', async () => {
    await repo.softDelete(id);
    const removidos = await pool.query("SELECT deleted_at FROM ciclolactacao WHERE updated_at >= '2021-01-01' AND id_ciclo_lactacao = $1", [id]);
    expect(removidos.rows).toHaveLength(1);
    expect(removidos.rows[0].deleted_at).not.toBeNull();
    await repo.restaurar(id);
    const restaurados = await pool.query("SELECT deleted_at FROM ciclolactacao WHERE updated_at >= '2021-01-01' AND id_ciclo_lactacao = $1", [id]);
    expect(restaurados.rows).toEqual([{ deleted_at: null }]);
  });
});
