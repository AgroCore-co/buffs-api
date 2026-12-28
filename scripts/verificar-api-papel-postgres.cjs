const { readFileSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
const { SchedulerRegistry } = require('@nestjs/schedule');
const { createRequire } = require('node:module');
const { sign } = createRequire(require.resolve('passport-jwt'))('jsonwebtoken');
const request = require('supertest');
const { Client } = require('pg');
const dotenv = require('dotenv');
dotenv.config({ quiet: true });

const arquivo = process.argv.find(arg => arg.startsWith('--conexao='))?.slice('--conexao='.length);
if (arquivo) process.env.DATABASE_URL = dotenv.parse(readFileSync(arquivo)).DATABASE_URL;

// Os tokens deste teste autenticam apenas na instância local da API.
process.env.SUPABASE_JWT_SECRET = randomBytes(32).toString('hex');
process.env.NODE_ENV = 'test';

async function executar() {
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 12000 });
  require('ts-node/register/transpile-only');
  require('tsconfig-paths/register');
  const { AppModule } = require('../src/app.module.ts');
  let app;
  await db.connect();
  try {
    await db.query('BEGIN READ ONLY');
    const { rows: [permissao] } = await db.query(`
      SELECT current_user AS papel, r.rolbypassrls AS bypass,
        r.rolsuper OR r.rolcreaterole OR r.rolcreatedb AS administrativo,
        pg_has_role(current_user,'buffs_api','USAGE') AS herda_api,
        row_security_active('public.bufalo') AS rls,
        has_table_privilege(current_user,'public.usuariopropriedade','DELETE') AS pode_desligar,
        has_table_privilege(current_user,'public.bufalo','TRUNCATE') AS pode_truncar,
        has_schema_privilege(current_user,'buffs_migracao','USAGE') AS acessa_arquivo,
        has_table_privilege(current_user,'public.etl_jobs','SELECT') AS acessa_etl
      FROM pg_roles r WHERE r.rolname=current_user
    `);
    if (!permissao.herda_api || permissao.bypass || permissao.administrativo || !permissao.rls ||
        !permissao.pode_desligar || permissao.pode_truncar || permissao.acessa_arquivo || permissao.acessa_etl) {
      throw new Error('A conta informada não tem a combinação esperada de permissões.');
    }

    const { rows: [cenario] } = await db.query(`
      SELECT u.auth_id AS "authId", p.id_propriedade AS permitida, outra.id_propriedade AS negada
      FROM public.propriedade p JOIN public.usuario u ON u.id_usuario=p.id_dono
      JOIN public.propriedade outra ON outra.id_dono<>u.id_usuario AND outra.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND NOT EXISTS (
        SELECT FROM public.usuariopropriedade v
        WHERE v.id_usuario=u.id_usuario AND v.id_propriedade=outra.id_propriedade
      ) ORDER BY p.id_propriedade, outra.id_propriedade LIMIT 1
    `);
    await db.query('ROLLBACK');
    if (!cenario) throw new Error('Não há duas propriedades independentes para o teste.');

    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    await app.init();
    const agenda = app.get(SchedulerRegistry);
    for (const [nome] of agenda.getCronJobs()) agenda.deleteCronJob(nome);

    const token = sign({ sub: cenario.authId }, process.env.SUPABASE_JWT_SECRET, { expiresIn: '2m' });
    const http = request(app.getHttpServer());
    const caminhos = [
      ['perfil', '/usuarios/me', 200],
      ['propriedade permitida', '/propriedades/' + cenario.permitida, 200],
      ['sincronização', '/sync/bufalos?propriedadeId=' + cenario.permitida, 200],
      ['sanitário', '/sync/sanitario/eventos?propriedadeId=' + cenario.permitida, 200],
      ['reprodução', '/sync/reproducao?propriedadeId=' + cenario.permitida, 200],
      ['dashboard', '/dashboard/' + cenario.permitida, 200],
      ['propriedade alheia', '/propriedades/' + cenario.negada, 404],
      ['sincronização alheia', '/sync/bufalos?propriedadeId=' + cenario.negada, 404],
    ];
    const verificacoes = [];
    for (const [nome, rota, esperado] of caminhos) {
      const resposta = await http.get(rota).set('Authorization', 'Bearer ' + token);
      verificacoes.push({ nome, status: resposta.status, esperado });
    }
    console.log(JSON.stringify({ permissao, verificacoes }, null, 2));
    if (verificacoes.some(v => v.status !== v.esperado)) process.exitCode = 1;
  } finally {
    if (app) await app.close();
    await db.end();
  }
}

executar().catch(error => {
  console.error('Validação não concluída:', error.code ?? error.name);
  process.exitCode = 1;
});
