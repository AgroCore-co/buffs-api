import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../../database/schema';
import { AlertaRepositoryDrizzle } from './alerta.repository.drizzle';

import { executarComLockAgendamento } from '../../../core/database/lock-agendamento';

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
      id_alerta uuid PRIMARY KEY DEFAULT gen_random_uuid(), animal_id uuid, grupo varchar(100), localizacao varchar(100), motivo text NOT NULL,
      nicho varchar(20) NOT NULL, data_alerta timestamptz NOT NULL, prioridade varchar(20) NOT NULL, observacao text,
      visto boolean, id_evento_origem uuid, tipo_evento_origem varchar(50), id_propriedade uuid,
      created_at timestamptz DEFAULT now(), updated_at timestamptz, deleted_at timestamptz
    )`);
    await pool.query(`CREATE TABLE alertaleitura (id_alerta uuid, id_usuario uuid, visto boolean, atualizado_em timestamptz);
      CREATE FUNCTION buffs_usuario_atual() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid'`);
    await pool.query("INSERT INTO alertas (id_alerta, motivo, nicho, data_alerta, prioridade, visto, id_propriedade, updated_at) VALUES ($1, 'motivo', 'MANEJO', now(), 'MEDIA', false, $2, '2020-01-01')", [id, propriedade]);
    await pool.query("CREATE TABLE bufalo (id_bufalo uuid PRIMARY KEY, id_propriedade uuid, deleted_at timestamptz); CREATE TABLE propriedade (id_propriedade uuid PRIMARY KEY, deleted_at timestamptz)");
    await pool.query("INSERT INTO propriedade (id_propriedade) VALUES ($1)", [propriedade]);
    repo = new AlertaRepositoryDrizzle({ db: drizzle(pool, { schema }) } as any, { logError: jest.fn() } as any);
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`); await admin.end(); }
  });
  it('omite alerta removido das leituras e mantém marcador para sincronização', async () => {
    expect((await repo.findOne(id)).data).not.toBeNull();
    expect((await repo.remove(id, [propriedade])).error).toBeNull();
    expect((await repo.findOne(id)).data).toBeNull();
    expect((await repo.countAll({ propriedades: [propriedade] })).count).toBe(0);
    const sincronizacao = await pool.query("SELECT deleted_at FROM alertas WHERE id_alerta = $1 AND updated_at >= '2021-01-01'", [id]);
    expect(sincronizacao.rows).toHaveLength(1);
    expect(sincronizacao.rows[0].deleted_at).not.toBeNull();
  });

  it('bloqueia leitura, confirmação e exclusão fora do escopo e recusa animal legado de outra fazenda', async () => {
    const outro = randomUUID(), animal = randomUUID(), inconsistente = randomUUID(), local = randomUUID();
    await pool.query('INSERT INTO propriedade (id_propriedade) VALUES ($1)', [outro]);
    await pool.query('INSERT INTO bufalo (id_bufalo,id_propriedade) VALUES ($1,$2)', [animal, outro]);
    await pool.query("INSERT INTO alertas (id_alerta, animal_id, id_propriedade, motivo, nicho, prioridade, data_alerta, visto) VALUES ($1,$3,$4,'inconsistente','MANEJO','MEDIA',now(),false),($2,null,$5,'local','MANEJO','MEDIA',now(),false)", [inconsistente, local, animal, propriedade, outro]);
    expect((await repo.findOne(inconsistente, [propriedade])).data).toBeNull();
    expect((await repo.findOne(local, [propriedade])).data).toBeNull();
    expect((await repo.setVisto(local, true, [propriedade])).data).toBeNull();
    expect((await repo.remove(local, [propriedade])).error).toMatchObject({ code: 'PGRST116' });
    expect((await repo.findOne(local, [outro])).data).toMatchObject({ visto: false, deletedAt: null });
    expect((await repo.countAll({ propriedades: [propriedade] })).count).toBe(0);
    const resultado = await repo.create({ id_propriedade: propriedade, animal_id: animal, motivo: 'Vínculo inválido', nicho: 'MANEJO', prioridade: 'MEDIA', data_alerta: '2026-01-01' } as any);
    expect(resultado.data).toBeNull();
    expect(resultado.error).toMatchObject({ message: expect.stringContaining('Animal indisponível') });
  });

  it('não compartilha locks entre fazendas e libera a sessão após falha do job', async () => {
    const chaveA = 'alertas:' + randomUUID(), chaveB = 'alertas:' + randomUUID();
    const trabalho = jest.fn();
    await expect(executarComLockAgendamento(pool, chaveA, async () => {
      expect(await executarComLockAgendamento(pool, chaveA, trabalho)).toBe(false);
      expect(trabalho).not.toHaveBeenCalled();
      expect(await executarComLockAgendamento(pool, chaveB, trabalho)).toBe(true);
      throw new Error('falha da rotina');
    })).rejects.toThrow('falha da rotina');
    expect(await executarComLockAgendamento(pool, chaveA, trabalho)).toBe(true);
    expect(trabalho).toHaveBeenCalledTimes(2);
  });
});
