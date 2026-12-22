import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { CoberturaRepositoryDrizzle } from './cobertura.repository.drizzle';

const databaseUrl = process.env.BUFFS_TEST_DATABASE_URL;
const postgresDescribe = databaseUrl ? describe : describe.skip;

postgresDescribe('registro de parto com PostgreSQL isolado', () => {
  let admin: Pool;
  let pool: Pool;
  let repo: CoberturaRepositoryDrizzle;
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
    repo = new CoberturaRepositoryDrizzle({ db: drizzle(pool) } as any);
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
});
