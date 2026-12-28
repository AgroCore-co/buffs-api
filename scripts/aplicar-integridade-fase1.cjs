const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { Client } = require('pg');
require('dotenv').config({ quiet: true });

const aplicar = process.argv.includes('--aplicar');
const projetoTeste = process.argv.find(arg => arg.startsWith('--projeto-teste='))?.split('=')[1];
const arquivoTeste = process.argv.find(arg => arg.startsWith('--conexao-teste='))?.slice('--conexao-teste='.length);

function conexaoAlvo() {
  const conexao = arquivoTeste
    ? require('dotenv').parse(readFileSync(arquivoTeste)).BUFFS_MIGRATION_DATABASE_URL
    : process.env.BUFFS_MIGRATION_DATABASE_URL;
  if (!conexao || !projetoTeste || !/^[a-z0-9]{20}$/.test(projetoTeste)) {
    throw new Error('Informe --projeto-teste e uma conexão de teste explícita em BUFFS_MIGRATION_DATABASE_URL.');
  }
  const url = new URL(conexao);
  const usuario = decodeURIComponent(url.username);
  const direto = url.hostname === 'db.' + projetoTeste + '.supabase.co';
  const pooler = url.hostname.endsWith('.pooler.supabase.com') && usuario.endsWith('.' + projetoTeste);
  if ((!direto && !pooler) || url.pathname !== '/postgres') {
    throw new Error('A conexão não pertence ao projeto de teste informado.');
  }
  return conexao;
}

const migrations = [
  '0004_cargos-por-propriedade.sql',
  'operacoes/sanear-legado-fase1.sql',
  '0005_integridade-vinculos-propriedade.sql',
  '0006_papel-restrito-api.sql',
  '0007_validar-integridade-propriedade.sql',
];

async function executar() {
  const connectionString = conexaoAlvo();
  const cliente = new Client({ connectionString, connectionTimeoutMillis: 12000 });
  let etapa = 'conexão';
  await cliente.connect();
  try {
    const { rows: [banco] } = await cliente.query('SELECT current_database() AS nome, current_user AS papel');
    if (banco.nome !== 'postgres' || banco.papel !== 'postgres') {
      throw new Error('A migração exige o banco e o papel administrativo do projeto de teste.');
    }
    await cliente.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    await cliente.query("SET LOCAL search_path = public, pg_catalog; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '90s'");
    for (const arquivo of migrations) {
      etapa = arquivo;
      const corpo = readFileSync(resolve(__dirname, '../drizzle', arquivo), 'utf8')
        .replace(/^BEGIN;\s*$/m, '')
        .replace(/^COMMIT;\s*$/m, '');
      await cliente.query(corpo);
    }
    etapa = 'verificação';
    const { rows: resumo } = await cliente.query(`
      SELECT tabela, acao, count(*)::int AS total
      FROM buffs_migracao.fase1_antes GROUP BY tabela, acao ORDER BY tabela, acao
    `);
    const { rows: [validacao] } = await cliente.query(`
      SELECT count(*)::int AS regras,
        count(*) FILTER (WHERE NOT c.convalidated)::int AS pendentes
      FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
      WHERE t.relnamespace='public'::regnamespace
        AND (starts_with(c.conname,'fk_escopo_') OR starts_with(c.conname,'ck_escopo_'))
    `);
    if (validacao.regras !== 41 || validacao.pendentes !== 0) throw new Error('Validação incompleta.');
    await cliente.query(aplicar ? 'COMMIT' : 'ROLLBACK');
    console.log(JSON.stringify({ projetoTeste, aplicado: aplicar, resumo, validacao }, null, 2));
  } catch (error) {
    await cliente.query('ROLLBACK').catch(() => {});
    console.error(JSON.stringify({ etapa, codigo: error.code, tabela: error.table, regra: error.constraint, mensagem: error.code ? undefined : error.message }));
    process.exitCode = 1;
  } finally {
    await cliente.end();
  }
}

executar().catch(error => {
  console.error('Falha na preparação administrativa:', error.code ?? (error instanceof TypeError ? error.name : error.message));
  process.exitCode = 1;
});
