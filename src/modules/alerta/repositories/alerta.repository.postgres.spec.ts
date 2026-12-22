import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../../database/schema';
import { AlertaRepositoryDrizzle } from './alerta.repository.drizzle';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('alertas e sincronização com PostgreSQL isolado', () => {
  let admin: Pool;
  let pool: Pool;
  let repo: AlertaRepositoryDrizzle;
  const namespace = `teste_alerta_${randomUUID().replace(/-/g, '')}`;
  const id = '11111111-1111-4111-8111-111111111111';
  const propriedade = '22222222-2222-4222-8222-222222222222';

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${namespace}"`);
    pool = new Pool({ connectionString: url, options: `-c search_path=${namespace}` });
    await pool.query(`CREATE TABLE alertas (
      id_alerta uuid PRIMARY KEY, animal_id uuid, grupo varchar(100), localizacao varchar(100), motivo text NOT NULL,
      nicho varchar(20) NOT NULL, data_alerta timestamptz NOT NULL, prioridade varchar(20) NOT NULL, observacao text,
      visto boolean, id_evento_origem uuid, tipo_evento_origem varchar(50), id_propriedade uuid,
      created_at timestamptz DEFAULT now(), updated_at timestamptz, deleted_at timestamptz
    )`);
    await pool.query("INSERT INTO alertas (id_alerta, motivo, nicho, data_alerta, prioridade, visto, id_propriedade, updated_at) VALUES ($1, 'motivo', 'MANEJO', now(), 'MEDIA', false, $2, '2020-01-01')", [id, propriedade]);
    repo = new AlertaRepositoryDrizzle({ db: drizzle(pool, { schema }) } as any, { logError: jest.fn() } as any);
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`); await admin.end(); }
  });
  it('omite alerta removido das leituras e mantém marcador para sincronização', async () => {
    expect((await repo.findOne(id)).data).not.toBeNull();
    expect((await repo.remove(id)).error).toBeNull();
    expect((await repo.findOne(id)).data).toBeNull();
    expect((await repo.countAll({ propriedades: [propriedade] })).count).toBe(0);
    const sincronizacao = await pool.query("SELECT deleted_at FROM alertas WHERE id_alerta = $1 AND updated_at >= '2021-01-01'", [id]);
    expect(sincronizacao.rows).toHaveLength(1);
    expect(sincronizacao.rows[0].deleted_at).not.toBeNull();
  });
});
