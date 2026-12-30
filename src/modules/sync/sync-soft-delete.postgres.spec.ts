import { randomUUID } from 'crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { LactacaoRepositoryDrizzle } from '../producao/lactacao/repositories/lactacao.repository.drizzle';

import { getTableConfig } from 'drizzle-orm/pg-core';
import * as tabelas from '../../database/schema';
import * as relacoes from '../../database/relations';
import { SyncRepository } from './repositories/sync.repository';
import { SyncEventosSanitariosRepository } from './repositories/sync-eventos-sanitarios.repository';
import { SyncBufalosRepository } from './repositories/sync-bufalos.repository';
import { BufalosPlanilhaService } from '../data-ingestion/services/bufalos-planilha.service';
import { Workbook } from 'exceljs';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('exclusão incremental com PostgreSQL isolado', () => {
  let admin: Pool;
  let pool: Pool;
  let repo: LactacaoRepositoryDrizzle;
  let db: any;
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
    for (const tabela of [tabelas.bufalo, tabelas.grupo, tabelas.raca, tabelas.medicacoes, tabelas.dadossanitarios, tabelas.materialgenetico]) {
      const { name, columns } = getTableConfig(tabela);
      const ddl = columns.map(column => '"' + column.name + '" ' + column.getSQLType()).join(', ');
      await pool.query('CREATE TABLE "' + name + '" (' + ddl + ')');
    }
    db = { db: drizzle(pool, { schema: { ...tabelas, ...relacoes } }) };
    repo = new LactacaoRepositoryDrizzle(db);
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

  it('preserva exclusões locais e omite conflitos de propriedade nos dados, totais e cursor', async () => {
    const a = randomUUID(), b = randomUUID(), animalA = randomUUID(), animalB = randomUUID();
    const medA = randomUUID(), medB = randomUUID(), local = randomUUID(), irregular = randomUUID();
    const grupoB = randomUUID();
    await pool.query('INSERT INTO grupo (id_grupo,id_propriedade) VALUES ($1,$2)', [grupoB, b]);
    await pool.query("INSERT INTO bufalo (id_bufalo,id_propriedade,id_pai,id_grupo,brinco,updated_at) VALUES ($1,$3,$2,$5,'BR-01','2026-02-01'),($2,$4,null,null,'BR-01','2026-02-01')", [animalA, animalB, a, b, grupoB]);
    await pool.query("INSERT INTO medicacoes (id_medicacao,id_propriedade,medicacao) VALUES ($1,$3,'Local'),($2,$4,'Externa')", [medA, medB, a, b]);
    await pool.query("INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao,updated_at,deleted_at) VALUES ($1,$3,$4,'2026-02-02',now()),($2,$3,$5,'2028-01-01',null)", [local, irregular, animalA, medA, medB]);
    const sync = new SyncRepository(db);
    const log = { logError: jest.fn() } as any;
    const incremental = new SyncEventosSanitariosRepository(db, log);
    const bufalos = new SyncBufalosRepository(db, log);
    const inicial = await sync.listDadosSanitariosByPropriedade(a, 1, 0);
    expect(inicial.total).toBe(1);
    expect(inicial.updatedAt).toMatch(/^2026-02-02/);
    expect(inicial.data).toMatchObject([{ idSanit: local, deletedAt: expect.any(String) }]);
    expect(await incremental.findByPropriedade(a, '2026-01-01')).toMatchObject([{ idSanit: local, deletedAt: expect.any(String) }]);
    expect(await incremental.findByPropriedade(a, '2027-01-01')).toEqual([]);
    expect((await sync.listBufalosByPropriedade(a, 10, 0)).data).toMatchObject([{ idBufalo: animalA, idPai: null, idGrupo: null }]);
    expect(await bufalos.findByPropriedade(a, '2026-01-01')).toMatchObject([{ idBufalo: animalA, idPai: null, idGrupo: null }]);

    const planilhas = new BufalosPlanilhaService(db, {} as any, { validatePropriedadeAccess: jest.fn() } as any, { getUserId: async () => 'usuario' } as any);
    const diretorio = await mkdtemp(join(tmpdir(), 'teste-planilha-'));
    try {
      const workbook = new Workbook();
      const arquivo = join(diretorio, 'bufalos.xlsx');
      await planilhas.exportar(a, { sub: 'auth' }, arquivo);
      await workbook.xlsx.readFile(arquivo);
      const [aba] = workbook.worksheets;
      expect(aba.rowCount).toBe(2);
      expect(aba.getRow(2).getCell(2).value).toBe('BR-01');
      expect(aba.getRow(2).getCell(8).value).toBeNull();
      expect(aba.getRow(2).getCell(9).value).toBeNull();
    } finally {
      await rm(diretorio, { recursive: true, force: true });
    }
  });
});
