import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { IaClient } from '../../../core/ia/ia-client';
import { of } from 'rxjs';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { throwError } from 'rxjs';
import { AlertaProducaoService } from '../../alerta/services/alerta-producao.service';
import { ProducaoRepositoryDrizzle } from '../../alerta/repositories/producao.repository.drizzle';
import { Test } from '@nestjs/testing';
import * as ExcelJS from 'exceljs';
import { sign } from 'jsonwebtoken';
import { prepararIaLocal } from '../../../../test/ia-integracao-local';
import { comFalhasIa, cronometrar, percentil } from '../../../../test/medir-latencia-ia';
import request = require('supertest');
import { AppModule } from '../../../app.module';
import { DatabaseService } from '../../../core/database/database.service';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { AlertasScheduler } from '../../alerta/alerta.scheduler';
import { AlertasService } from '../../alerta/alerta.service';
import { NichoAlerta } from '../../alerta/dto/create-alerta.dto';
import { AlertaSanitarioService } from '../../alerta/services/alerta-sanitario.service';
import { BufaloService } from '../../rebanho/bufalo/bufalo.service';
import { BufaloScheduler } from '../../rebanho/bufalo/bufalo.scheduler';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { setTimeout as esperar } from 'node:timers/promises';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { contextoOrganizacao } from '../../../core/organizacao/contexto-organizacao';
import { EscopoOrganizacaoService } from '../../../core/organizacao/escopo-organizacao.service';
import { OrganizacaoRepository } from '../../../core/organizacao/organizacao.repository';
import * as schema from '../../../database/schema';
import { Cargo } from '../enums/cargo.enum';
import { PropriedadeRepositoryHelper } from './helper/propriedade.repository.helper';
import { UsuarioPropriedadeRepositoryDrizzle } from './usuario-propriedade.repository.drizzle';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('Cargos e desligamento por propriedade com PostgreSQL', () => {
  const namespace = 'teste_cargos_' + randomUUID().replace(/-/g, '');
  const loginApi = 'login_' + namespace;
  const senhaApi = randomUUID().replace(/-/g, '');
  const donoA = randomUUID(), donoB = randomUUID(), gerente = randomUUID(), funcionario = randomUUID();
  const fazendaA = randomUUID(), fazendaB = randomUUID(), removida = randomUUID(), fazendaRollback = randomUUID();
  let admin: Pool;
  let pool: Pool;
  let vinculos: UsuarioPropriedadeRepositoryDrizzle;
  let auth: AuthHelperService;
  let organizacoes: OrganizacaoRepository;
  let escopo: EscopoOrganizacaoService;
  let orgA: string;
  let orgB: string;
  let urlApi: URL;
  const animalA = randomUUID(), animalB = randomUUID(), animalRemovido = randomUUID();
  const coberturaB = randomUUID(), materialB = randomUUID();
  const vacinaB = randomUUID(), medicacaoB = randomUUID(), pesagemB = randomUUID();
  const cicloB = randomUUID(), ordenhaB = randomUUID(), ordenhaRemovidaB = randomUUID();
  const estoqueB = randomUUID(), retiradaB = randomUUID();
  const industriaB = randomUUID(), definicaoB = randomUUID(), registroB = randomUUID(), grupoB = randomUUID();
  const alertaA = randomUUID(), alertaB = randomUUID(), movimentoB = randomUUID();
  const loteB = randomUUID(), loteRemovidoB = randomUUID(), racaGlobal = randomUUID();

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'buffs_api') THEN CREATE ROLE buffs_api; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      END $$;
    `);
    await admin.query(`CREATE ROLE "${loginApi}" LOGIN INHERIT PASSWORD '${senhaApi}'; GRANT buffs_api TO "${loginApi}"`);
    await admin.query('CREATE SCHEMA "' + namespace + '"');
    pool = new Pool({ connectionString: url, options: '-c search_path=' + namespace });
    await pool.query(`
      CREATE TABLE usuario (
        id_usuario uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_id varchar NOT NULL UNIQUE,
        nome varchar, email varchar, telefone varchar, cargo varchar, id_endereco uuid,
        created_at timestamptz, updated_at timestamptz
      );
      CREATE TABLE endereco (
        id_endereco uuid PRIMARY KEY DEFAULT gen_random_uuid(), pais varchar, estado varchar, cidade varchar,
        bairro varchar, rua varchar, cep varchar, numero varchar, ponto_referencia varchar,
        created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE propriedade (
        id_propriedade uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_dono uuid REFERENCES usuario, nome varchar NOT NULL DEFAULT 'Fazenda',
        id_endereco uuid, cnpj varchar, p_abcb boolean, tipo_manejo varchar,
        created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE grupo (
        id_propriedade uuid REFERENCES propriedade, id_grupo uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        nome_grupo varchar, color varchar, deleted_at timestamptz
      );
      CREATE TABLE lote (
        id_lote uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_propriedade uuid REFERENCES propriedade,
        id_grupo uuid REFERENCES grupo, tipo_lote varchar, nome_lote varchar, area_m2 numeric, geo_mapa text,
        status varchar, qtd_max integer, descricao varchar,
        created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE etl_jobs (id uuid PRIMARY KEY);
      CREATE TABLE usuariopropriedade (
        id_usuario uuid REFERENCES usuario, id_propriedade uuid REFERENCES propriedade,
        created_at timestamptz, PRIMARY KEY (id_usuario, id_propriedade)
      );
    `);
    const tabelasOperacionais = [
      schema.ciclolactacao, schema.dadoslactacao, schema.estoqueleite, schema.coleta,
      schema.industria, schema.alimentacaodef, schema.alimregistro, schema.alertas, schema.movlote,
    ];
    for (const tabela of [
      schema.bufalo, schema.dadosreproducao, schema.materialgenetico, schema.dadossanitarios,
      schema.medicacoes, schema.dadoszootecnicos, schema.raca, ...tabelasOperacionais,
    ]) {
      const { name, columns } = getTableConfig(tabela);
      const ddl = columns.map(coluna => '"' + coluna.name + '" ' + coluna.getSQLType()).join(', ');
      await pool.query('CREATE TABLE "' + name + '" (' + ddl + ')');
    }
    for (const tabela of tabelasOperacionais) {
      const { name } = getTableConfig(tabela);
      await pool.query(`
        GRANT SELECT, INSERT, UPDATE ON ${name} TO buffs_api;
        CREATE POLICY buffs_api_operacao ON ${name} TO buffs_api USING (true) WITH CHECK (true);
      `);
    }
    await pool.query(`
      ALTER TABLE bufalo ALTER COLUMN id_bufalo SET DEFAULT gen_random_uuid();
      CREATE UNIQUE INDEX ux_bufalo_brinco_propriedade_ativo
        ON bufalo (id_propriedade, lower(btrim(brinco)))
        WHERE deleted_at IS NULL AND btrim(brinco) <> '';
      ALTER TABLE alimregistro ALTER COLUMN id_registro SET DEFAULT gen_random_uuid();
      ALTER TABLE alertas ADD PRIMARY KEY (id_alerta), ALTER COLUMN id_alerta SET DEFAULT gen_random_uuid(),
        ALTER COLUMN visto SET DEFAULT false, ALTER COLUMN created_at SET DEFAULT now(),
        ALTER COLUMN updated_at SET DEFAULT now();
    `);
    await pool.query(
      "INSERT INTO usuario (id_usuario,auth_id,cargo) VALUES ($1,'auth-dono-a','PROPRIETARIO'),($2,'auth-dono-b','PROPRIETARIO'),($3,'auth-gerente','GERENTE'),($4,'auth-funcionario','VETERINARIO')",
      [donoA, donoB, gerente, funcionario],
    );
    await pool.query('INSERT INTO propriedade (id_propriedade,id_dono,deleted_at) VALUES ($1,$5,null),($2,$6,null),($3,$5,now()),($4,$5,null)',
      [fazendaA, fazendaB, removida, fazendaRollback, donoA, donoB]);
    await pool.query('INSERT INTO usuariopropriedade (id_usuario,id_propriedade) VALUES ($1,$3),($1,$4),($2,$3),($2,$4),($2,$5),($6,$4)',
      [gerente, funcionario, fazendaA, fazendaB, removida, donoA]);
    const migracao = readFileSync('drizzle/0004_cargos-por-propriedade.sql', 'utf8');
    await pool.query(migracao);
    const migracaoOrganizacoes = readFileSync('drizzle/0008_organizacoes-e-vinculos.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoOrganizacoes);
    await pool.query(`
      GRANT USAGE ON SCHEMA "${namespace}" TO buffs_api, anon, authenticated;
      GRANT SELECT, INSERT, UPDATE ON usuario TO buffs_api;
      ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
      CREATE POLICY buffs_api_operacao ON usuario TO buffs_api USING (true) WITH CHECK (true);
      GRANT SELECT, INSERT, UPDATE ON raca TO buffs_api;
      ALTER TABLE raca ENABLE ROW LEVEL SECURITY;
      CREATE POLICY buffs_api_operacao ON raca TO buffs_api USING (true) WITH CHECK (true);
      GRANT SELECT (id) ON etl_jobs TO buffs_api;
      GRANT SELECT, INSERT, UPDATE, DELETE ON usuariopropriedade TO buffs_api;
      ALTER TABLE usuariopropriedade ENABLE ROW LEVEL SECURITY;
      CREATE POLICY buffs_api_operacao ON usuariopropriedade TO buffs_api USING (true) WITH CHECK (true);
      GRANT SELECT, INSERT, UPDATE ON endereco TO buffs_api;
      ALTER TABLE endereco ENABLE ROW LEVEL SECURITY;
      CREATE POLICY buffs_api_operacao ON endereco TO buffs_api USING (true) WITH CHECK (true);
      GRANT SELECT, INSERT, UPDATE ON propriedade TO buffs_api;
      ALTER TABLE propriedade ENABLE ROW LEVEL SECURITY;
      CREATE POLICY buffs_api_operacao ON propriedade TO buffs_api USING (true) WITH CHECK (true);
      GRANT SELECT, INSERT, UPDATE ON bufalo, grupo, lote TO buffs_api;
      GRANT SELECT ON dadosreproducao, materialgenetico, dadossanitarios, medicacoes, dadoszootecnicos TO buffs_api;
      CREATE POLICY buffs_api_operacao ON dadosreproducao TO buffs_api USING (true);
      CREATE POLICY buffs_api_operacao ON materialgenetico TO buffs_api USING (true);
      CREATE POLICY buffs_api_operacao ON dadossanitarios TO buffs_api USING (true);
      CREATE POLICY buffs_api_operacao ON medicacoes TO buffs_api USING (true);
      CREATE POLICY buffs_api_operacao ON dadoszootecnicos TO buffs_api USING (true);
      ALTER TABLE bufalo ENABLE ROW LEVEL SECURITY;
      ALTER TABLE grupo ENABLE ROW LEVEL SECURITY;
      ALTER TABLE lote ENABLE ROW LEVEL SECURITY;
      CREATE POLICY buffs_api_operacao ON bufalo TO buffs_api USING (true) WITH CHECK (true);
      CREATE POLICY buffs_api_operacao ON grupo TO buffs_api USING (true) WITH CHECK (true);
      CREATE POLICY buffs_api_operacao ON lote TO buffs_api USING (true) WITH CHECK (true);
    `);
    await pool.query('INSERT INTO bufalo (id_propriedade, id_bufalo) VALUES ($1,$5),($2,$6),($3,gen_random_uuid()),($4,$7),(null,gen_random_uuid())',
      [fazendaA, fazendaB, fazendaRollback, removida, animalA, animalB, animalRemovido]);
    await pool.query('INSERT INTO dadosreproducao (id_reproducao,id_propriedade,id_bufala,dt_evento) VALUES ($1,$2,$3,now())',
      [coberturaB, fazendaB, animalB]);
    await pool.query("INSERT INTO medicacoes (id_medicacao,id_propriedade,tipo_tratamento,medicacao) VALUES ($1,$2,'VACINACAO','Vacina B')",
      [medicacaoB, fazendaB]);
    await pool.query('INSERT INTO dadossanitarios (id_sanit,id_propriedade,id_bufalo,id_medicao,dt_aplicacao) VALUES ($1,$2,$3,$4,now())',
      [vacinaB, fazendaB, animalB, medicacaoB]);
    await pool.query('INSERT INTO materialgenetico (id_material,id_propriedade,id_bufalo_origem) VALUES ($1,$2,$3)', [materialB, fazendaB, animalB]);
    await pool.query('INSERT INTO dadoszootecnicos (id_zootec,id_bufalo,dt_registro) VALUES ($1,$2,now())', [pesagemB, animalB]);
    await pool.query('INSERT INTO grupo(id_propriedade,id_grupo) VALUES ($1,gen_random_uuid()),($2,$3)', [fazendaA, fazendaB, grupoB]);
    await pool.query('INSERT INTO ciclolactacao (id_ciclo_lactacao,id_propriedade,id_bufala,dt_parto,padrao_dias) VALUES ($1,$2,$3,now(),305)',
      [cicloB, fazendaB, animalB]);
    await pool.query('INSERT INTO dadoslactacao (id_lact,id_propriedade,id_bufala,id_ciclo_lactacao,dt_ordenha,qt_ordenha) VALUES ($1,$2,$3,$4,now(),8)',
      [ordenhaB, fazendaB, animalB, cicloB]);
    await pool.query('INSERT INTO dadoslactacao (id_lact,id_propriedade,id_bufala,id_ciclo_lactacao,dt_ordenha,updated_at,deleted_at) VALUES ($1,$2,$3,$4,now(),now(),now())',
      [ordenhaRemovidaB, fazendaB, animalB, cicloB]);
    await pool.query('INSERT INTO estoqueleite (id_estoque,id_propriedade,quantidade,dt_registro) VALUES ($1,$2,20,now())', [estoqueB, fazendaB]);
    await pool.query("INSERT INTO industria (id_industria,id_propriedade,nome) VALUES ($1,$2,'Laticínio B')", [industriaB, fazendaB]);
    await pool.query('INSERT INTO coleta (id_coleta,id_propriedade,id_industria,quantidade,dt_coleta) VALUES ($1,$2,$3,10,now())',
      [retiradaB, fazendaB, industriaB]);
    await pool.query("INSERT INTO alimentacaodef (id_aliment_def,id_propriedade,tipo_alimentacao) VALUES ($1,$2,'Silagem')", [definicaoB, fazendaB]);
    await pool.query('INSERT INTO alimregistro (id_registro,id_propriedade,id_grupo,id_aliment_def,quantidade,dt_registro) VALUES ($1,$2,$3,$4,4,now())',
      [registroB, fazendaB, grupoB, definicaoB]);
    await pool.query("INSERT INTO lote(id_lote,id_propriedade,nome_lote,updated_at,deleted_at) VALUES (gen_random_uuid(),$1,'Lote A',null,null),($3,$2,'Lote B',null,null),($4,$2,'Lote removido',now(),now())",
      [fazendaA, fazendaB, loteB, loteRemovidoB]);
    await pool.query('INSERT INTO movlote (id_movimento,id_propriedade,id_grupo,id_lote_atual,dt_entrada) VALUES ($1,$2,$3,$4,now())',
      [movimentoB, fazendaB, grupoB, loteB]);
    await pool.query(`
      INSERT INTO alertas (id_alerta,id_propriedade,animal_id,motivo,nicho,data_alerta,updated_at)
      VALUES ($1,$3,$5,'Alerta A','MANEJO',now(),null),($2,$4,$6,'Alerta B','MANEJO',now(),null)
    `, [alertaA, alertaB, fazendaA, fazendaB, animalA, animalB]);
    const migracaoRls = readFileSync('drizzle/0009_rls-rebanho.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoRls);
    const migracaoRlsDominios = readFileSync('drizzle/0010_rls-reproducao-saude-zootecnia.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoRlsDominios);
    const migracaoProducaoAlimentacao = readFileSync('drizzle/0011_rls-producao-leite-alimentacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoProducaoAlimentacao);
    const migracaoAlertasMovLote = readFileSync('drizzle/0012_rls-alertas-movimentacoes-lote.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoAlertasMovLote);
    const migracaoPropriedades = readFileSync('drizzle/0013_rls-propriedades-enderecos-vinculos.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoPropriedades);
    const migracaoPerfis = readFileSync('drizzle/0014_rls-perfis-catalogo-etl.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoPerfis);
    const migracaoDesempenho = readFileSync('drizzle/0015_desempenho-rebanho-sincronizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoDesempenho);
    const migracaoJobs = readFileSync('drizzle/0016_desempenho-jobs-alertas-maturidade.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoJobs);
    const migracaoConvites = readFileSync('drizzle/0017_convites-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoConvites);
    const migracaoAdministracaoConvites = readFileSync('drizzle/0018_administracao-convites-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoAdministracaoConvites);
    const migracaoMembros = readFileSync('drizzle/0019_vinculos-ativos-membros.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoMembros);
    const migracaoAuditoria = readFileSync('drizzle/0020_auditoria-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoAuditoria);
    const migracaoDesempenhoAuditoria = readFileSync('drizzle/0021_desempenho-auditoria-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoDesempenhoAuditoria);
    const migracaoPaginacaoConvites = readFileSync('drizzle/0022_paginacao-convites-emitidos.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoPaginacaoConvites);
    const migracaoPaginacaoMembros = readFileSync('drizzle/0023_paginacao-membros-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoPaginacaoMembros);
    const migracaoCargosOrganizacao = readFileSync('drizzle/0024_gestao-cargos-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoCargosOrganizacao);
    const migracaoSaidaOrganizacao = readFileSync('drizzle/0025_saida-voluntaria-organizacao.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoSaidaOrganizacao);
    const migracaoTransferenciaTitularidade = readFileSync('drizzle/0026_transferencia-titularidade.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoTransferenciaTitularidade);
    const migracaoRestauracaoPropriedade = readFileSync('drizzle/0027_restauracao-propriedade.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoRestauracaoPropriedade);
    const migracaoLeituraAlertas = readFileSync('drizzle/0028_leitura-alertas-por-conta.sql', 'utf8').replaceAll('public.', namespace + '.');
    await pool.query(migracaoLeituraAlertas);
    await pool.query(readFileSync('drizzle/0029_alertas-queda-producao.sql', 'utf8').replaceAll('public.', namespace + '.'));
    await pool.query("UPDATE usuario SET nome = 'Proprietário B' WHERE id_usuario = $1", [donoB]);
    await pool.query('UPDATE dadoslactacao SET id_usuario = $1 WHERE id_lact = $2', [donoB, ordenhaB]);
    await pool.query('UPDATE alimregistro SET id_usuario = $1 WHERE id_registro = $2', [donoB, registroB]);
    await pool.query("INSERT INTO raca (id_raca,nome) VALUES ($1,'Murrah')", [racaGlobal]);
    urlApi = new URL(url!);
    urlApi.username = loginApi;
    urlApi.password = senhaApi;
    urlApi.searchParams.set('options', '-c search_path=' + namespace);
    const db = { db: drizzle(pool, { schema }) } as any;
    organizacoes = new OrganizacaoRepository(db);
    escopo = new EscopoOrganizacaoService(organizacoes);
    orgA = (await organizacoes.listarDoUsuario(donoA)).find(item => item.cargo === 'ADMIN')!.idOrganizacao;
    orgB = (await escopo.resolver(donoB, undefined)).idOrganizacao!;
    vinculos = new UsuarioPropriedadeRepositoryDrizzle(db);
    auth = new AuthHelperService({} as any, vinculos, new PropriedadeRepositoryHelper(db), {} as any);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) {
      try {
        await admin.query('DROP SCHEMA IF EXISTS "' + namespace + '" CASCADE');
        await admin.query('DROP ROLE IF EXISTS "' + loginApi + '"');
      } finally {
        await admin.end();
      }
    }
  });

  it('migra o cargo legado e deriva propriedade pelo dono cadastrado', async () => {
    const escopo = await auth.getCargosPorPropriedade(donoA);
    expect(escopo.get(fazendaA)).toBe(Cargo.PROPRIETARIO);
    expect(escopo.get(fazendaB)).toBe(Cargo.FUNCIONARIO);
    expect(escopo.has(removida)).toBe(false);
    expect((await auth.getCargosPorPropriedade(gerente)).get(fazendaA)).toBe(Cargo.GERENTE);
    await expect(pool.query('UPDATE usuariopropriedade SET cargo = $1 WHERE id_usuario = $2', [Cargo.PROPRIETARIO, gerente]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('agrupa propriedades do mesmo dono e rejeita vínculos e transferências entre organizações', async () => {
    expect(orgA).not.toBe(orgB);
    const mapa = await pool.query('SELECT id_organizacao FROM propriedade WHERE id_dono = $1', [donoA]);
    expect(mapa.rows).toEqual(Array.from({ length: 3 }, () => ({ id_organizacao: orgA })));
    await expect(pool.query(
      "INSERT INTO usuariopropriedade (id_usuario, id_propriedade, id_organizacao, cargo) VALUES ($1,$2,$3,'FUNCIONARIO')",
      [donoB, fazendaA, orgB],
    )).rejects.toMatchObject({ code: '23503', constraint: 'fk_vinculo_propriedade_organizacao' });
    await expect(pool.query(
      "INSERT INTO usuariopropriedade (id_usuario, id_propriedade, id_organizacao, cargo) VALUES ($1,$2,$3,'FUNCIONARIO')",
      [donoB, fazendaA, orgA],
    )).rejects.toMatchObject({ code: '23503', constraint: 'fk_vinculo_usuario_organizacao' });
    await expect(pool.query('UPDATE propriedade SET id_organizacao = $1 WHERE id_propriedade = $2', [orgB, fazendaA]))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('restringe o acesso às tabelas de organizações ao papel da API', async () => {
    const cliente = await pool.connect();
    try {
      await cliente.query('SET ROLE buffs_api');
      for (const tabela of ['organizacao', 'usuarioorganizacao', 'usuariopropriedade', 'propriedade', 'endereco', 'usuario']) {
        expect((await cliente.query('SELECT * FROM ' + tabela)).rowCount).toBe(0);
      }
      expect((await cliente.query('SELECT id_raca FROM raca')).rows).toEqual([{ id_raca: racaGlobal }]);
      await expect(cliente.query('SELECT id FROM etl_jobs')).rejects.toMatchObject({ code: '42501' });
      await expect(cliente.query('INSERT INTO etl_jobs VALUES (gen_random_uuid())')).rejects.toMatchObject({ code: '42501' });
      for (const papel of ['anon', 'authenticated']) {
        await cliente.query('SET ROLE ' + papel);
        await expect(cliente.query('SELECT * FROM raca')).rejects.toMatchObject({ code: '42501' });
        await expect(cliente.query('SELECT * FROM etl_jobs')).rejects.toMatchObject({ code: '42501' });
        await expect(cliente.query('SELECT * FROM usuarioorganizacao')).rejects.toMatchObject({ code: '42501' });
        await expect(cliente.query('SELECT * FROM buffs_propriedades_para_jobs()')).rejects.toMatchObject({ code: '42501' });
        await expect(cliente.query("SELECT buffs_criar_organizacao('Indevida')")).rejects.toMatchObject({ code: '42501' });
      }
    } finally {
      await cliente.query('RESET ROLE');
      cliente.release();
    }
  });

  it('seleciona a organização do membro e mantém requisições concorrentes isoladas', async () => {
    await expect(escopo.resolver(gerente, undefined)).rejects.toThrow(BadRequestException);
    await expect(escopo.resolver(gerente, [orgA, orgB])).rejects.toThrow(BadRequestException);
    await expect(escopo.resolver(donoB, orgA)).rejects.toThrow(ForbiddenException);

    const a = await escopo.resolver(gerente, orgA);
    const b = await escopo.resolver(gerente, orgB);
    await Promise.all([
      contextoOrganizacao.run(a, async () => {
        expect(await auth.getUserPropriedades(gerente)).toEqual([fazendaA]);
        await expect(auth.validatePropriedadeAccess(gerente, fazendaB)).rejects.toThrow(NotFoundException);
        await expect(vinculos.atualizarCargoDoVinculo(gerente, funcionario, fazendaB, Cargo.FUNCIONARIO))
          .rejects.toThrow(NotFoundException);
      }),
      contextoOrganizacao.run(b, async () => {
        expect(await auth.getUserPropriedades(gerente)).toEqual([fazendaB]);
        await expect(auth.validatePropriedadeAccess(gerente, fazendaA)).rejects.toThrow(NotFoundException);
      }),
    ]);
  });

  it('aplica o escopo validado pelo guard na API com o papel restrito', async () => {
    const segredo = 'segredo-local-de-teste';
    const authIdNovo = randomUUID();
    const authIdFuncionario = randomUUID();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({
        createAuthClient: () => ({
          auth: {
            signUp: async ({ email }: { email: string }) => ({
              data: { user: { id: email.startsWith('funcionario') ? authIdFuncionario : authIdNovo, identities: [{}] }, session: null },
              error: null,
            }),
          },
        }),
      })
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const bearer = 'Bearer ' + sign({ sub: 'auth-gerente' }, segredo);
      const dono = 'Bearer ' + sign({ sub: 'auth-dono-b' }, segredo);
      const proprietarioA = 'Bearer ' + sign({ sub: 'auth-dono-a' }, segredo);

      await api.get('/organizacoes').expect(401);
      await api.get('/organizacoes').set('Authorization', bearer).expect(200)
        .expect(({ body }) => expect(body.map(item => item.idOrganizacao)).toEqual(expect.arrayContaining([orgA, orgB])));
      await api.get('/propriedades').set('Authorization', bearer).expect(400);
      await api.get('/propriedades').set('Authorization', dono).set('X-Organizacao-Id', orgA).expect(403);
      await api.get('/propriedades/' + fazendaB).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      await Promise.all([
        api.get('/propriedades').set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(200)
          .expect(({ body }) => expect(body.propriedades.map(item => item.idPropriedade)).toEqual([fazendaA])),
        api.get('/propriedades').set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200)
          .expect(({ body }) => expect(body.propriedades.map(item => item.idPropriedade)).toEqual([fazendaB])),
      ]);

      await api.get('/lotes/propriedade/' + fazendaA).set('Authorization', proprietarioA).set('X-Organizacao-Id', orgA).expect(200)
        .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ nomeLote: 'Lote A' })]));
      await api.get('/lotes/' + loteB).set('Authorization', proprietarioA).set('X-Organizacao-Id', orgA).expect(404);

      const consultaOrdenhas = { propriedadeId: fazendaB, updated_at: '2000-01-01T00:00:00.000Z' };
      await api.get('/sync/ordenha').query(consultaOrdenhas).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => expect(body).toEqual([
          expect.objectContaining({ idLact: ordenhaRemovidaB, deletedAt: expect.any(String) }),
        ]));
      await api.get('/sync/ordenha').query(consultaOrdenhas).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      const registros = '/alimentacao/registros/propriedade/' + fazendaB;
      await api.get(registros).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200);
      await api.get(registros).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);

      const terceiro = 'Bearer ' + sign({ sub: 'auth-funcionario' }, segredo);
      await api.get('/racas').expect(401);
      await api.get('/usuarios/' + donoB).set('Authorization', terceiro).set('X-Organizacao-Id', orgB).expect(404);
      await api.get(registros).set('Authorization', terceiro).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => expect(body.data[0].usuario).toEqual({ nome: 'Proprietário B' }));
      await api.get('/ordenhas/bufala/' + animalB).set('Authorization', terceiro).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => expect(body.data).toContainEqual(expect.objectContaining({
          idLact: ordenhaB, usuario: { idUsuario: donoB, nome: 'Proprietário B' },
        })));
      await api.get('/racas').set('Authorization', terceiro).expect(200)
        .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idRaca: racaGlobal })]));
      await api.get('/sync/racas').set('Authorization', terceiro).expect(200)
        .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idRaca: racaGlobal })]));
      await api.get('/data-ingestion/jobs/' + randomUUID()).set('Authorization', terceiro).expect(404);
      await api.post('/propriedades/' + fazendaB + '/data-ingestion/leite').set('Authorization', terceiro).expect(404);

      const { body: funcionarioCriado } = await api.post('/auth/signup-funcionario')
        .set('Authorization', bearer).set('X-Organizacao-Id', orgA)
        .send({ email: 'funcionario@teste.example', nome: 'Funcionário A', password: 'senha-local', cargo: Cargo.FUNCIONARIO, idPropriedade: fazendaA })
        .expect(201);
      const idFuncionarioNovo: string = funcionarioCriado.user.idUsuario;
      await api.get('/usuarios/' + idFuncionarioNovo).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(200);
      await api.get('/usuarios/' + idFuncionarioNovo).set('Authorization', dono).set('X-Organizacao-Id', orgB).expect(404);
      const tokenFuncionario = 'Bearer ' + sign({ sub: authIdFuncionario }, segredo);
      await api.patch('/usuarios/' + idFuncionarioNovo).set('Authorization', tokenFuncionario)
        .send({ nome: 'Nome atualizado' }).expect(200)
        .expect(({ body }) => expect(body.nome).toBe('Nome atualizado'));

      const { body: cadastro } = await api.post('/auth/signup-proprietario')
        .send({ email: 'proprietario@teste.example', nome: 'Proprietário', password: 'senha-de-teste' }).expect(201);
      const novoDono: string = cadastro.user.idUsuario;
      const novoBearer = 'Bearer ' + sign({ sub: authIdNovo }, segredo);
      await api.get('/organizacoes').set('Authorization', novoBearer).expect(200).expect([]);
      await api.get('/racas').set('Authorization', novoBearer).expect(200)
        .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idRaca: racaGlobal })]));

      const { body: enderecoProprio } = await api.post('/enderecos').set('Authorization', novoBearer)
        .send({ pais: 'Brasil', estado: 'SP', cidade: 'São Paulo' }).expect(201);
      const enderecoDeOutroDono = randomUUID();
      await pool.query('INSERT INTO endereco (id_endereco, id_criador) VALUES ($1,$2)', [enderecoDeOutroDono, donoB]);
      const dadosPropriedade = { nome: 'Primeira Fazenda', cnpj: '12.345.678/0001-99' };
      await api.post('/propriedades').set('Authorization', novoBearer)
        .send({ ...dadosPropriedade, idEndereco: enderecoDeOutroDono }).expect(403);
      expect(await organizacoes.listarDoUsuario(novoDono)).toEqual([]);
      const { body: criada } = await api.post('/propriedades').set('Authorization', novoBearer)
        .send({ ...dadosPropriedade, idEndereco: enderecoProprio.idEndereco }).expect(201);
      await api.get('/organizacoes').set('Authorization', novoBearer).expect(200)
        .expect([{ idOrganizacao: criada.idOrganizacao, nome: dadosPropriedade.nome, cargo: 'ADMIN' }]);
      await api.get('/enderecos/' + enderecoProprio.idEndereco).set('Authorization', novoBearer).expect(200);
      await api.patch('/enderecos/' + enderecoProprio.idEndereco).set('Authorization', novoBearer)
        .send({ cidade: 'Campinas' }).expect(200)
        .expect(({ body }) => expect(body.cidade).toBe('Campinas'));

      const { body: segundaOrg } = await api.post('/organizacoes').set('Authorization', novoBearer)
        .send({ nome: 'Segunda organização' }).expect(201);
      await api.post('/propriedades').set('Authorization', novoBearer).set('X-Organizacao-Id', segundaOrg.idOrganizacao)
        .send({ ...dadosPropriedade, idEndereco: enderecoProprio.idEndereco }).expect(403);
      await api.get('/enderecos/' + enderecoProprio.idEndereco).set('Authorization', novoBearer)
        .set('X-Organizacao-Id', segundaOrg.idOrganizacao).expect(404);
      await api.get('/usuarios/me').set('Authorization', novoBearer).expect(200)
        .expect(({ body }) => expect(body.cargos_por_propriedade).toEqual([
          { id_propriedade: criada.idPropriedade, cargo: 'PROPRIETARIO' },
        ]));

      // O vínculo legado aparece em ambas as organizações, mas nenhuma pode editar o endereço compartilhado.
      const compartilhado = randomUUID();
      try {
        await pool.query("INSERT INTO endereco (id_endereco,cidade) VALUES ($1,'Endereço legado')", [compartilhado]);
        await pool.query('UPDATE propriedade SET id_endereco = $1 WHERE id_propriedade IN ($2,$3)', [compartilhado, fazendaA, fazendaB]);
        const rotaEndereco = '/enderecos/' + compartilhado;
        await api.get(rotaEndereco).set('Authorization', proprietarioA).set('X-Organizacao-Id', orgA).expect(200);
        await api.get(rotaEndereco).set('Authorization', dono).set('X-Organizacao-Id', orgB).expect(200);
        await api.patch(rotaEndereco).set('Authorization', proprietarioA).set('X-Organizacao-Id', orgA)
          .send({ cidade: 'Outra cidade' }).expect(404);
        await api.delete(rotaEndereco).set('Authorization', dono).set('X-Organizacao-Id', orgB).expect(404);
      } finally {
        await pool.query('UPDATE propriedade SET id_endereco = null WHERE id_endereco = $1', [compartilhado]);
        await pool.query('DELETE FROM endereco WHERE id_endereco = $1', [compartilhado]);
      }
    } finally {
      await app.close();
    }
  });

  it('pagina o rebanho da organização ativa e sincroniza exclusões no limite do cursor', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    const [primeiro, segundo, externo, excluido] = Array.from({ length: 4 }, () => randomUUID());
    try {
      await app.init();
      await pool.query(`
        INSERT INTO bufalo (id_bufalo, id_propriedade, status, dt_nascimento, updated_at, deleted_at) VALUES
          ($1,$5,true,'2020-01-01','2026-01-01',null), ($2,$6,true,'2021-01-01','2026-01-01',null),
          ($3,$7,true,'2019-01-01','2026-02-01',null), ($4,$5,true,'2018-01-01','2026-02-01','2026-02-01')
      `, [primeiro, segundo, externo, excluido, fazendaA, fazendaRollback, fazendaB]);
      const api = request(app.getHttpServer());
      const token = 'Bearer ' + sign({ sub: 'auth-dono-a' }, segredo);
      for (const [page, idBufalo] of [[1, primeiro], [2, segundo]] as const) {
        await api.get('/bufalos').query({ page, limit: 1 }).set('Authorization', token).set('X-Organizacao-Id', orgA)
          .expect(200).expect(({ body }) => {
            expect(body.data).toEqual([expect.objectContaining({ idBufalo })]);
            expect(body.meta).toMatchObject({ page, total: 2 });
          });
      }
      const desde = '2026-02-01T00:00:00.000Z';
      await api.get('/sync/bufalos').query({ propriedadeId: fazendaA, updated_at: desde })
        .set('Authorization', token).set('X-Organizacao-Id', orgA)
        .expect(200).expect(({ body }) => expect(body).toEqual([
          expect.objectContaining({ idBufalo: excluido, deletedAt: expect.any(String) }),
        ]));
      await api.get('/sync/bufalos').query({ propriedadeId: fazendaB, updated_at: desde })
        .set('Authorization', token).set('X-Organizacao-Id', orgA).expect(404);
    } finally {
      await app.close();
      await pool.query('DELETE FROM bufalo WHERE id_bufalo = ANY ($1::uuid[])', [[primeiro, segundo, externo, excluido]]);
    }
  });

  it.each([
    ['cobertura', coberturaB],
    ['material-genetico', materialB],
    ['vacinacao', vacinaB],
    ['medicamentos', medicacaoB],
    ['dados-zootecnicos', pesagemB],
    ['lactacao', cicloB],
    ['ordenhas', ordenhaB],
    ['producao-diaria', estoqueB],
    ['retiradas', retiradaB],
    ['laticinios', industriaB],
    ['alimentacoes-def', definicaoB],
    ['alimentacao/registros', registroB],
  ])('restringe a rota %s à organização selecionada', async (caminho, id) => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const bearer = 'Bearer ' + sign({ sub: 'auth-funcionario' }, segredo);
      const url = '/' + caminho + '/' + id;
      await api.get(url).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200);
      await api.get(url).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
    } finally {
      await app.close();
    }
  });

  it('mantém a criação de registro alimentar na transação do escopo selecionado', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const bearer = 'Bearer ' + sign({ sub: 'auth-funcionario' }, segredo);
      const dados = {
        id_propriedade: fazendaB, id_grupo: grupoB, id_aliment_def: definicaoB, quantidade: 6, unidade_medida: 'kg',
      };
      const rota = '/alimentacao/registros';
      await api.post(rota).set('Authorization', bearer).set('X-Organizacao-Id', orgA).send(dados).expect(404);
      const { body } = await api.post(rota).set('Authorization', bearer).set('X-Organizacao-Id', orgB).send(dados).expect(201);
      expect(body).toMatchObject({ idPropriedade: fazendaB, idGrupo: grupoB, idAlimentDef: definicaoB });
      const { rows } = await pool.query('SELECT id_propriedade FROM alimregistro WHERE id_registro = $1', [body.idRegistro]);
      expect(rows).toEqual([{ id_propriedade: fazendaB }]);
    } finally {
      await app.close();
    }
  });

  it('isola alertas e movimentações e sincroniza exclusões somente na organização selecionada', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const bearer = 'Bearer ' + sign({ sub: 'auth-funcionario' }, segredo);
      const alerta = '/alertas/' + alertaB;
      const movimento = '/mov-lote/' + movimentoB;

      await api.get(alerta).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200);
      await api.patch(alerta + '/visto?status=true').set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      await api.get(movimento).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200);
      await api.get(movimento).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      await api.delete(movimento).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      await api.get('/mov-lote/historico/grupo/' + grupoB).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => expect(body.total_movimentacoes).toBe(1));

      await api.delete(alerta).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(204);
      await api.get(alerta).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(404);
      const querySync = { propriedadeId: fazendaB, updated_at: '2000-01-01T00:00:00.000Z' };
      await api.get('/sync/alertas').query(querySync).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => expect(body).toEqual([
          expect.objectContaining({ idAlerta: alertaB, deletedAt: expect.any(String) }),
        ]));
      await api.get('/sync/alertas').query(querySync).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      const syncPaginado = '/sync/' + fazendaB + '/alertas';
      await api.get(syncPaginado).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => {
          expect(body.meta.total).toBe(1);
          expect(body.data).toEqual([expect.objectContaining({ id: alertaB, deleted_at: expect.any(String) })]);
        });
      await api.get(syncPaginado).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
      await api.get('/sync/lotes').query(querySync).set('Authorization', bearer).set('X-Organizacao-Id', orgB).expect(200)
        .expect(({ body }) => expect(body).toEqual([
          expect.objectContaining({ idLote: loteRemovidoB, deletedAt: expect.any(String) }),
        ]));
      await api.get('/sync/lotes').query(querySync).set('Authorization', bearer).set('X-Organizacao-Id', orgA).expect(404);
    } finally {
      await app.close();
    }
  });

  it('pagina os jobs reais por propriedade e deduplica retornos sanitários inclusive na concorrência', async () => {
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: 'segredo-local-de-teste' }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    const listarAlertasDoJob = () => pool.query(`
      SELECT id_propriedade, animal_id, count(*)::int AS total, count(DISTINCT id_evento_origem)::int AS origens
      FROM alertas WHERE tipo_evento_origem = 'DADOS_SANITARIOS' AND visto IS NOT TRUE
      GROUP BY id_propriedade, animal_id
    `);
    try {
      await app.init();
      await pool.query("UPDATE dadossanitarios SET necessita_retorno = true, dt_retorno = now() + interval '1 day' WHERE id_sanit = $1", [vacinaB]);
      await pool.query(`
        INSERT INTO dadossanitarios (id_sanit,id_propriedade,id_bufalo,dt_aplicacao,necessita_retorno,dt_retorno)
        SELECT gen_random_uuid(),$1::uuid,$3::uuid,now(),true,now() + interval '1 day' FROM generate_series(1,105)
        UNION ALL SELECT gen_random_uuid(),$2::uuid,$4::uuid,now(),true,now() + interval '1 day'
      `, [fazendaA, removida, animalA, animalRemovido]);

      const scheduler = app.get(AlertasScheduler);
      const database = app.get(DatabaseService);
      const sanitario = app.get(AlertaSanitarioService);
      await expect(database.executarJobNaPropriedade(fazendaA, () => sanitario.verificarTratamentos(fazendaB)))
        .resolves.toBe(0);
      const clienteLock = await database.getPool().connect();
      const chave = 'alertas:00:00:' + fazendaB;
      try {
        await clienteLock.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [chave]);
        await scheduler.verificarTratamentos();
        expect((await listarAlertasDoJob()).rows).toEqual([
          { id_propriedade: fazendaA, animal_id: animalA, total: 105, origens: 105 },
        ]);
      } finally {
        try {
          await clienteLock.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [chave]);
        } finally {
          clienteLock.release();
        }
      }

      await scheduler.verificarTratamentos();
      await scheduler.verificarTratamentos();
      const { rows } = await listarAlertasDoJob();
      const esperados = [
        { id_propriedade: fazendaA, animal_id: animalA, total: 105, origens: 105 },
        { id_propriedade: fazendaB, animal_id: animalB, total: 1, origens: 1 },
      ];
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(expect.arrayContaining(esperados));

      await pool.query("UPDATE alertas SET visto = true WHERE tipo_evento_origem = 'DADOS_SANITARIOS' AND id_evento_origem = $1", [vacinaB]);
      const verificarB = (idPropriedade: string) =>
        database.executarJobNaPropriedade(fazendaB, () => sanitario.verificarTratamentos(idPropriedade));
      const criados = await Promise.all([verificarB(fazendaB), verificarB(fazendaB.toUpperCase())]);
      expect(criados.sort()).toEqual([0, 1]);
      expect((await listarAlertasDoJob()).rows).toEqual(expect.arrayContaining(esperados));

      expect((await database.db.execute(sql`SELECT id_alerta FROM alertas`)).rows).toEqual([]);
      expect((await database.db.execute(sql`SELECT id_propriedade FROM propriedade`)).rows).toEqual([]);

      await pool.query(`
        INSERT INTO bufalo (id_bufalo,id_propriedade,nome,nivel_maturidade,dt_nascimento,sexo,status)
        SELECT gen_random_uuid(),$1,'Teste paginação','B',now() - interval '5 years','F',true
        FROM generate_series(1,1002)
      `, [fazendaA]);
      await pool.query(`
        UPDATE bufalo SET nivel_maturidade = 'B', dt_nascimento = now() - interval '5 years', sexo = 'F', status = true
        WHERE id_bufalo IN ($1,$2,$3)
      `, [animalA, animalB, animalRemovido]);
      await app.get(BufaloScheduler).handleMaturityUpdate();
      const { rows: maturidade } = await pool.query('SELECT id_bufalo, nivel_maturidade FROM bufalo WHERE id_bufalo IN ($1,$2,$3)',
        [animalA, animalB, animalRemovido]);
      expect(Object.fromEntries(maturidade.map(item => [item.id_bufalo, item.nivel_maturidade])))
        .toEqual({ [animalA]: 'V', [animalB]: 'V', [animalRemovido]: 'B' });
      const { rows: paginas } = await pool.query(
        "SELECT nivel_maturidade, count(*)::int AS total FROM bufalo WHERE nome = 'Teste paginação' AND id_propriedade = $1 GROUP BY nivel_maturidade",
        [fazendaA],
      );
      expect(paginas).toEqual([{ nivel_maturidade: 'V', total: 1002 }]);
    } finally {
      await app.close();
      await pool.query("DELETE FROM bufalo WHERE nome = 'Teste paginação' AND id_propriedade = $1", [fazendaA]);
    }
  }, 20000);

  const pythonIa = process.env.BUFFS_IA_PYTHON;
  (pythonIa ? it : it.skip)('integra NestJS, FastAPI e PostgREST no mesmo PostgreSQL local', async () => {
    const [femea, touro, outroMacho, idCiclo, cicloEncerrado] = Array.from({ length: 5 }, () => randomUUID());
    const segredo = 'segredo-local-integracao-backends';
    const ano = new Date().getFullYear();
    const dia = (dias: number) => new Date(Date.now() - dias * 86400_000).toISOString().slice(0, 10);
    const referencias = Array.from({ length: 12 }, () => randomUUID());
    const ids = [femea, touro, outroMacho, ...referencias];
    const fazendasBench = Array.from({ length: 3 }, () => randomUUID());

    await pool.query(`GRANT USAGE ON SCHEMA "${namespace}" TO service_role;
      GRANT SELECT ON usuario, usuarioorganizacao, usuariopropriedade, propriedade, bufalo, materialgenetico,
        ciclolactacao, dadoslactacao, dadosreproducao, dadossanitarios TO service_role`);

    const ia = await prepararIaLocal(url!, namespace, pythonIa!);
    let app: Awaited<ReturnType<typeof moduloLocal>> | undefined;
    async function moduloLocal(urlIa = ia.urlIa) {
      const modulo = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(ConfigService).useValue(new ConfigService({
          DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo, IA_API_URL: urlIa, IA_INTERNAL_KEY: ia.chave,
        }))
        .overrideProvider(SupabaseService).useValue({})
        .compile();
      const aplicacao = modulo.createNestApplication({ logger: false });
      aplicacao.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
      return aplicacao;
    }

    try {
      await pool.query(`INSERT INTO bufalo (id_bufalo,id_propriedade,nome,sexo,status)
        SELECT id, $2, 'Animal da integração', 'F', true FROM unnest($1::uuid[]) AS id`, [ids, fazendaA]);
      await pool.query(`UPDATE bufalo SET sexo = 'M' WHERE id_bufalo IN ($1,$2)`, [touro, outroMacho]);
      await pool.query(`UPDATE bufalo SET id_pai = $2 WHERE id_bufalo = $1`, [femea, touro]);
      await pool.query(`INSERT INTO ciclolactacao (id_ciclo_lactacao,id_propriedade,id_bufala,dt_parto,dt_secagem_real,padrao_dias,status)
        VALUES ($1,$3,$4,$5,null,305,'Em Lactação'), ($2,$3,$4,make_date($6-1,1,1),make_date($6,1,1),305,'Seca')`,
        [idCiclo, cicloEncerrado, fazendaA, femea, dia(150), ano]);
      await pool.query(`INSERT INTO ciclolactacao (id_ciclo_lactacao,id_propriedade,id_bufala,dt_parto,dt_secagem_real,padrao_dias,status)
        SELECT gen_random_uuid(),$2,id,$3::date,$3::date + 300,305,'Seca' FROM unnest($1::uuid[]) AS id`,
        [referencias, fazendaA, dia(380)]);
      await pool.query(`INSERT INTO dadoslactacao (id_lact,id_propriedade,id_bufala,id_ciclo_lactacao,dt_ordenha,qt_ordenha)
        SELECT gen_random_uuid(), c.id_propriedade,c.id_bufala,c.id_ciclo_lactacao,c.dt_parto + dias * interval '1 day',
          CASE WHEN c.id_ciclo_lactacao = $2 AND dias >= 147 THEN 4 ELSE 8 END
        FROM ciclolactacao c CROSS JOIN LATERAL generate_series(1, CASE WHEN c.id_ciclo_lactacao = $2 THEN 149 ELSE 300 END) dias
        WHERE c.id_bufala = ANY($1::uuid[])`, [ids, idCiclo]);

      app = await moduloLocal();
      await app.init();
      const api = request(app.getHttpServer());
      const login = (sub: string) => 'Bearer ' + sign({ sub, session_id: randomUUID() }, segredo);
      const tokenDono = login('auth-dono-a');
      const ler = (rota: string, org = orgA, token = tokenDono) => api.get(rota).set('Authorization', token).set('X-Organizacao-Id', org);
      const previsao = '/producao/previsao-ciclo/' + femea;
      const femeas = '/ordenhas/femeas/em-lactacao/' + fazendaA;
      const resumo = '/ordenhas/bufala/' + femea + '/resumo-producao';
      const painel = '/dashboard/lactacao/' + fazendaA + '?ano=' + ano;
      const sync = '/sync/' + fazendaA + '/dashboard/lactacao';
      const verificar = () => api.post('/alertas/verificar/' + fazendaA).query({ nichos: 'PRODUCAO' })
        .set('Authorization', tokenDono).set('X-Organizacao-Id', orgA);

      await api.post('/producao/predicao').set('Authorization', tokenDono).send({ idFemea: femea }).expect(404);
      await ler(previsao).expect(503);
      await ler(femeas).expect(200).expect(({ body }) => expect(body).toContainEqual(expect.objectContaining({ idBufalo: femea, classificacao: null })));

      await ia.iniciar();
      await ler(previsao, orgB, login('auth-dono-b')).expect(404);
      await ler(previsao).expect(200).expect(({ body }) => expect(body).toMatchObject({
        idBufala: femea, situacao: 'em_lactacao', ciclo: { idCiclo }, quedaBrusca: expect.objectContaining({ percentual: expect.any(Number) }),
      }));
      await ler(femeas).expect(200).expect(({ body }) => expect(body).toContainEqual(expect.objectContaining({
        idBufalo: femea, classificacao: expect.any(String), nivel_provisorio: true,
      })));
      await ler(resumo).expect(200).expect(({ body }) => expect(body.referencia_externa.idCiclo).toBe(cicloEncerrado));
      const { body: dashboard } = await ler(painel).expect(200);
      expect(dashboard.ciclos).toContainEqual(expect.objectContaining({ id_ciclo_lactacao: cicloEncerrado, classificacao: expect.any(String) }));
      await ler(sync).expect(200).expect(({ body }) => expect(body.data[0].ciclos).toEqual(dashboard.ciclos));

      const { body: machos } = await ler('/reproducao/genealogia/machos-compativeis/' + femea).expect(200);
      expect(machos.machosEvitar).toContainEqual(expect.objectContaining({ idBufalo: touro, parentesco: 'pai-filha' }));
      expect(machos.machosCompativeis).toContainEqual(expect.objectContaining({ idBufalo: outroMacho, paisConhecidos: 0 }));
      await ler('/reproducao/simulacao/machos-compativeis/' + femea).expect(200).expect(({ body }) => expect(body).toEqual(machos));
      await api.post('/reproducao/simulacao').set('Authorization', tokenDono).set('X-Organizacao-Id', orgA)
        .send({ idMacho: outroMacho, idFemea: femea }).expect(201)
        .expect(({ body }) => expect(body.producaoFamilia.mae.quantidade).toBe(1));

      const gerar = () => app!.get(DatabaseService).executarJobNaPropriedade(fazendaA,
        () => app!.get(AlertaProducaoService).verificarQuedaProducao(fazendaA));
      expect(await gerar()).toBe(1);
      await verificar().expect(200).expect(({ body }) => expect(body.alertas_criados).toBe(0));
      const { rows: [alerta] } = await pool.query('SELECT id_alerta FROM alertas WHERE animal_id = $1 AND tipo_evento_origem = $2',
        [femea, 'QUEDA_PRODUCAO']);
      await api.patch(`/alertas/${alerta.id_alerta}/visto`).query({ status: true })
        .set('Authorization', tokenDono).set('X-Organizacao-Id', orgA).expect(200);
      expect(await gerar()).toBe(0);

      await ia.desligar();
      await ler(previsao).expect(503);
      await ler(sync).expect(200).expect(({ body }) => expect(body.data[0].ciclos.every(ciclo => ciclo.classificacao === null)).toBe(true));
      await pool.query("UPDATE alertas SET created_at = now() - interval '16 days' WHERE id_alerta = $1", [alerta.id_alerta]);
      const contagens = await Promise.all([gerar(), gerar()]);
      expect(contagens.sort()).toEqual([0, 1]);

      if (process.env.BUFFS_BENCH_IA === '1') {
        await ia.iniciar();
        await ler(previsao).expect(200);
        await pool.query(`INSERT INTO propriedade (id_propriedade,id_dono,id_organizacao)
          SELECT id,$2,$3 FROM unnest($1::uuid[]) AS id`, [fazendasBench, donoA, orgA]);
        await comFalhasIa(ia.urlIa, async controle => {
          const appBench = await moduloLocal(controle.url);
          try {
            await appBench.init();
            const apiBench = request(appBench.getHttpServer());
            const rotas = { previsao, femeas, resumo, painel, sync };
            for (const cenario of ['normal', 'lenta', 'indisponivel'] as const) {
              controle.cenario(cenario);
              const amostras = new Map<string, number[]>();
              const chamadasAntes = controle.chamadas();
              for (let i = 0; i < 3; i++) {
                await Promise.all(Object.entries(rotas).map(async ([nome, rota]) => {
                  const status = cenario !== 'normal' && nome === 'previsao' ? 503 : 200;
                  const { ms } = await cronometrar(async () => apiBench.get(rota)
                    .set('Authorization', tokenDono).set('X-Organizacao-Id', orgA).expect(status));
                  amostras.set(nome, [...(amostras.get(nome) ?? []), ms]);
                }));
              }
              console.info('BENCH IA CONSULTAS', JSON.stringify({ cenario, chamadas: controle.chamadas() - chamadasAntes,
                rotas: Object.fromEntries([...amostras].map(([nome, valores]) => [nome, {
                  amostras: valores, p50: percentil(valores, .5), max: Math.max(...valores),
                }])) }));
            }
            const repo = appBench.get(ProducaoRepositoryDrizzle);
            const local = jest.spyOn(repo, 'buscarProducoesRecentes');
            const ativas = await appBench.get(DatabaseService).listarPropriedadesParaJobs();
            for (const cenario of ['normal', 'lenta', 'indisponivel'] as const) {
              controle.cenario(cenario);
              const chamadasAntes = controle.chamadas();
              local.mockClear();
              const { ms } = await cronometrar(() => appBench.get(AlertasScheduler).verificarQuedaProducao());
              console.info('BENCH IA JOB', JSON.stringify({ cenario, ms, chamadas: controle.chamadas() - chamadasAntes,
                calculosLocais: local.mock.calls.length }));
              if (cenario !== 'normal') expect(new Set(local.mock.calls.map(([id]) => id))).toEqual(
                new Set(ativas.map(item => item.id)));
            }
          } finally {
            await appBench.close();
          }
        });
      }
    } finally {
      try {
        if (app) await app.close();
      } finally {
        await ia.fechar();
        await pool.query('DELETE FROM alertas WHERE animal_id = ANY($1::uuid[])', [ids]);
        await pool.query('DELETE FROM dadoslactacao WHERE id_bufala = ANY($1::uuid[])', [ids]);
        await pool.query('DELETE FROM ciclolactacao WHERE id_bufala = ANY($1::uuid[])', [ids]);
        await pool.query('DELETE FROM bufalo WHERE id_bufalo = $1', [femea]);
        await pool.query('DELETE FROM bufalo WHERE id_bufalo = ANY($1::uuid[])', [ids]);
        await pool.query('DELETE FROM propriedade WHERE id_propriedade = ANY($1::uuid[])', [fazendasBench]);
      }
    }
  }, process.env.BUFFS_BENCH_IA === '1' ? 150000 : 45000);

  it('compartilha os candidatos entre rotas e recusa familiares de fora da propriedade na simulação', async () => {
    const segredo = 'segredo-local-de-touros';
    const [femea, livre, pai, irmao, inativo, excluido, fazendaVizinha, outraOrg] = Array.from({ length: 8 }, () => randomUUID());
    const candidatos = [femea, livre, pai, irmao, inativo, excluido, fazendaVizinha, outraOrg];
    const macho = (idBufalo: string, consanguinidadeProle = 0, paisConhecidos = 0) => ({
      idBufalo, consanguinidadeProle, paisConhecidos, riscoConsanguinidade: consanguinidadeProle > 6.25 ? 'Crítico' : 'Baixo',
    });
    const ia = {
      get: jest.fn((_url: string, opcoes) => of({ data: {
        femeaId: femea, limiteConsanguinidade: opcoes.params.max_consanguinidade, paisConhecidosFemea: 2,
        machosCompativeis: [macho(livre), macho(livre), macho(fazendaVizinha), macho(outraOrg), macho(inativo), macho(excluido), macho(femea)],
        machosEvitar: [
          { ...macho(pai, 25, 1), parentesco: 'pai-filha' },
          { ...macho(irmao, 12.5, 2), parentesco: 'meio-irmãos' },
          { ...macho(fazendaVizinha, 25), parentesco: 'pai-filha' },
          { ...macho(outraOrg, 25), parentesco: 'pai-filha' },
        ],
      } })),
      post: jest.fn(),
    };
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({
        DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo, IA_INTERNAL_KEY: 'chave-local',
      }))
      .overrideProvider(HttpService).useValue(ia)
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    try {
      for (const id of candidatos) {
        const propriedade = id === fazendaVizinha ? fazendaRollback : id === outraOrg ? fazendaB : fazendaA;
        await pool.query(`INSERT INTO bufalo (id_bufalo,id_propriedade,nome,sexo,status,deleted_at)
          VALUES ($1,$2,$3,$4,$5,$6)`, [id, propriedade, id === livre ? 'Touro disponível' : 'Animal da simulação',
          id === femea ? 'F' : 'M', id !== inativo, id === excluido ? new Date() : null]);
      }

      await app.init();
      const api = request(app.getHttpServer());
      const bearer = 'Bearer ' + sign({ sub: 'auth-dono-a', session_id: randomUUID() }, segredo);
      const listar = (rota: string, maxConsanguinidade: number, org = orgA) => api.get(rota + '/machos-compativeis/' + femea)
        .query({ maxConsanguinidade }).set('Authorization', bearer).set('X-Organizacao-Id', org);
      const simular = (idMacho: string) => api.post('/reproducao/simulacao').send({ idMacho, idFemea: femea })
        .set('Authorization', bearer).set('X-Organizacao-Id', orgA);
      const genealogiaRota = '/reproducao/genealogia';
      const simulacaoRota = '/reproducao/simulacao';
      const primeira = await listar(genealogiaRota, 4).expect(200);
      const segunda = await listar(simulacaoRota, 4).expect(200);
      expect(primeira.body).toEqual(segunda.body);
      expect(primeira.body).toEqual({
        femeaId: femea, limiteConsanguinidade: 4, paisConhecidosFemea: 2, totalEncontrados: 1,
        machosCompativeis: [{ idBufalo: livre, nome: 'Touro disponível', paisConhecidos: 0,
          riscoGenetico: 'BAIXO', consanguinidadeEstimada: 0, scoreCompatibilidade: 100 }],
        machosEvitar: [
          { idBufalo: pai, nome: 'Animal da simulação', paisConhecidos: 1,
            riscoGenetico: 'CRÍTICO', consanguinidadeEstimada: 25, parentesco: 'pai-filha' },
          { idBufalo: irmao, nome: 'Animal da simulação', paisConhecidos: 2,
            riscoGenetico: 'CRÍTICO', consanguinidadeEstimada: 12.5, parentesco: 'meio-irmãos' },
        ],
      });
      await listar(simulacaoRota, 4, orgB).expect(404);
      await listar(genealogiaRota, -1).expect(400);
      await listar(simulacaoRota, 101).expect(400);
      expect(ia.get).toHaveBeenCalledTimes(2);

      await simular(fazendaVizinha).expect(400);
      await simular(outraOrg).expect(404);
      await simular(excluido).expect(404);
      expect(ia.post).not.toHaveBeenCalled();

      const resposta = { machoId: livre, femeaId: femea,
        potencialCria: { grupos: [{ animais: [{ id: femea }, { id: null, nome: null }], ciclos: 2 }] },
        producaoFamilia: { mae: { animais: [], totalCiclo: 1250 }, filhasTouro: null, fazenda: null },
      };
      ia.post.mockReturnValueOnce(of({ data: resposta }));
      await simular(livre).expect(201).expect(({ body }) => expect(body).toEqual(resposta));
      const [, corpo, opcoes] = ia.post.mock.calls[0];
      expect(corpo).toEqual({ idMacho: livre, idFemea: femea });
      expect(opcoes.params).toBeUndefined();
      expect(opcoes.headers).toMatchObject({ 'x-organizacao-id': orgA, 'x-propriedade-id': fazendaA });
      for (const externo of [fazendaVizinha, outraOrg, excluido]) {
        ia.post.mockReturnValueOnce(of({ data: {
          ...resposta, producaoFamilia: { ...resposta.producaoFamilia, filhasTouro: { animais: [{ id: externo }], totalCiclo: 9999 } },
        } }));
        await simular(livre).expect(502).expect(({ body }) => expect(JSON.stringify(body)).not.toContain(externo));
      }
    } finally {
      await app.close();
      await pool.query('DELETE FROM bufalo WHERE id_bufalo = ANY($1::uuid[])', [candidatos]);
    }
  });

  it('integra previsão e níveis nas rotas de produção com RLS e volta a exibir níveis após indisponibilidade', async () => {
    const segredo = 'segredo-local-de-previsao';
    const [femea, macho, ativo, encerrado, semNivel] = Array.from({ length: 5 }, () => randomUUID());
    const ano = new Date().getFullYear();
    const previsao = {
      idBufala: femea, situacao: 'em_lactacao', ciclo: { idCiclo: ativo },
      secagem: { data: '2027-05-01' }, prenhez: { dias: 100 }, quedaBrusca: null, campoFuturo: { valor: true },
    };
    const referencia = {
      idCiclo: encerrado, cria: 1, total: 2000, mediaDia: 7, minimoTotal: 1900, minimoMediaDia: 6,
      situacao: 'acima', duasOrdenhas: false,
    };
    let atual: string | null = 'Fraca';
    let nivelEncerrado = 'Mediana';
    let erro: number | undefined;
    const ia = { get: jest.fn((url: string) => {
      if (erro) return throwError(() => ({ response: { status: erro } }));
      return of({ data: url.includes('/previsao-ciclo/') ? previsao : {
        idPropriedade: fazendaB,
        ciclos: [
          { idCiclo: ativo, idBufala: femea, nivel: atual, provisorio: true, motivoSemNivel: atual ? null : 'ciclo_recente' },
          { idCiclo: encerrado, idBufala: femea, nivel: nivelEncerrado, provisorio: false, motivoSemNivel: null },
          { idCiclo: semNivel, idBufala: animalA, nivel: 'Ótima', provisorio: false, motivoSemNivel: null },
        ],
        referenciaExterna: { [femea]: referencia, [animalA]: { ...referencia, total: 999999 } },
      } });
    }) };
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({
        DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo, IA_INTERNAL_KEY: 'chave-local',
      }))
      .overrideProvider(HttpService).useValue(ia)
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    try {
      await pool.query(`INSERT INTO bufalo (id_bufalo,id_propriedade,nome,sexo,status)
        VALUES ($1,$3,'Búfala da previsão','F',true), ($2,$3,'Macho da previsão','M',true)`, [femea, macho, fazendaB]);
      await pool.query(`INSERT INTO ciclolactacao (id_ciclo_lactacao,id_propriedade,id_bufala,dt_parto,dt_secagem_real,padrao_dias,status)
        VALUES ($1,$4,$5,make_date($6,2,1),null,305,'Em Lactação'),
               ($2,$4,$5,make_date($6-1,3,1),make_date($6,1,7),305,'Seca'),
               ($3,$4,$5,make_date($6-2,4,1),make_date($6,1,3),305,'Seca')`, [ativo, encerrado, semNivel, fazendaB, femea, ano]);
      await app.init();
      const api = request(app.getHttpServer());
      const token = (sub: string) => 'Bearer ' + sign({ sub, session_id: randomUUID() }, segredo);
      const ler = (rota: string, org = orgB, sub = 'auth-dono-b') => api.get(rota)
        .set('Authorization', token(sub)).set('X-Organizacao-Id', org);
      await api.post('/producao/predicao').set('Authorization', token('auth-dono-b')).send({ idFemea: femea }).expect(404);
      const rotaPrevisao = '/producao/previsao-ciclo/' + femea;
      const rotaLista = '/ordenhas/femeas/em-lactacao/' + fazendaB;
      const rotaResumo = `/ordenhas/bufala/${femea}/resumo-producao`;
      const rotaDashboard = '/dashboard/lactacao/' + fazendaB + '?ano=' + ano;
      const rotaSync = `/sync/${fazendaB}/dashboard/lactacao`;
      await ler(rotaPrevisao).expect(200).expect(({ body }) => expect(body).toEqual(previsao));
      await ler('/producao/previsao-ciclo/' + macho).expect(422);
      await ler('/producao/previsao-ciclo/' + randomUUID()).expect(404);
      await ler(rotaPrevisao, orgA, 'auth-dono-a').expect(404);
      expect(ia.get).toHaveBeenCalledTimes(1);
      expect(ia.get).toHaveBeenLastCalledWith(expect.stringContaining('/previsao-ciclo/'), expect.objectContaining({
        headers: expect.objectContaining({ 'x-user-id': 'auth-dono-b', 'x-organizacao-id': orgB, 'x-propriedade-id': fazendaB }),
      }));
      await ler(rotaLista).expect(200).expect(({ body }) => expect(body).toContainEqual(expect.objectContaining({
        idBufalo: femea, classificacao: 'Fraca', nivel_provisorio: true, motivo_sem_nivel: null,
      })));
      await ler(rotaResumo).expect(200).expect(({ body }) => expect(body).toMatchObject({
        nivel_ciclo_atual: 'Fraca', referencia_externa: referencia,
      }));
      const ciclosEsperados = [
        expect.objectContaining({ id_ciclo_lactacao: encerrado, classificacao: 'Mediana' }),
        expect.objectContaining({ id_ciclo_lactacao: semNivel, classificacao: null }),
      ];
      const { body: dashboard } = await ler(rotaDashboard).expect(200);
      expect(dashboard.ciclos).toEqual(ciclosEsperados);
      expect(ia.get).toHaveBeenCalledTimes(4);
      await ler(rotaSync).expect(200).expect(({ body }) => expect(body.data[0].ciclos).toEqual(ciclosEsperados));
      expect(ia.get).toHaveBeenCalledTimes(5);

      for (const status of [403, 404, 422]) {
        erro = status;
        await ler(rotaPrevisao).expect(status);
      }
      erro = 503;
      await ler(rotaPrevisao).expect(503);
      await ler(rotaLista).expect(200).expect(({ body }) => expect(body).toContainEqual(expect.objectContaining({
        idBufalo: femea, classificacao: null, nivel_provisorio: null, motivo_sem_nivel: null,
      })));
      await ler(rotaResumo).expect(200).expect(({ body }) => expect(body).toMatchObject({
        nivel_ciclo_atual: null, referencia_externa: null,
      }));
      await ler(rotaDashboard).expect(200).expect(({ body }) => {
        expect(body.media_rebanho_ano).toBe(dashboard.media_rebanho_ano);
        expect(body.ciclos.every(ciclo => ciclo.classificacao === null)).toBe(true);
      });
      await ler(rotaSync).expect(200).expect(({ body }) => {
        expect(body.data[0].ciclos.every(ciclo => ciclo.classificacao === null)).toBe(true);
      });

      erro = undefined;
      atual = null;
      await ler(rotaLista).expect(200).expect(({ body }) => expect(body).toContainEqual(expect.objectContaining({
        idBufalo: femea, classificacao: null, motivo_sem_nivel: 'ciclo_recente',
      })));
      nivelEncerrado = 'Boa';
      await ler(rotaSync).expect(200).expect(({ body }) => expect(body.data[0].ciclos[0]).toMatchObject({
        id_ciclo_lactacao: encerrado, classificacao: 'Boa',
      }));
      previsao.ciclo.idCiclo = cicloB;
      await ler(rotaPrevisao).expect(502);
    } finally {
      await app.close();
      await pool.query('DELETE FROM ciclolactacao WHERE id_bufala = $1', [femea]);
      await pool.query('DELETE FROM bufalo WHERE id_bufalo IN ($1,$2)', [femea, macho]);
    }
  });

  it('serializa a queda de produção entre cron e API, preserva leitura e reabre a janela após 15 dias', async () => {
    const segredo = 'segredo-local-de-queda';
    const diaEmUtc = (dias: number) => new Date(Date.now() - dias * 86400_000).toISOString().slice(0, 10);
    const [idBufala, idCiclo] = [randomUUID(), randomUUID()];
    const chamadasIa = jest.fn((_url, opcoes) => of({ data: {
      idPropriedade: opcoes.headers['x-propriedade-id'],
      quedas: [idBufala, animalA].map(id => ({ idBufala: id, data: diaEmUtc(1), dia: 180,
        percentual: 50, antes: 10, agora: 5, podeSerSecagem: true,
        doencaRegistrada: { nome: 'Mastite', data: diaEmUtc(2) } })),
    } }));
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({
        DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo, IA_INTERNAL_KEY: 'chave-local',
      }))
      .overrideProvider(HttpService).useValue({ get: chamadasIa })
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    try {
      await pool.query(`INSERT INTO bufalo (id_bufalo,id_propriedade,nome,sexo,status) VALUES ($1,$2,'Bufala do teste','F',true)`, [idBufala, fazendaB]);
      await pool.query(`INSERT INTO ciclolactacao (id_ciclo_lactacao,id_propriedade,id_bufala,dt_parto,padrao_dias,status)
        VALUES ($1,$2,$3,$4,305,'Em Lactação')`, [idCiclo, fazendaB, idBufala, diaEmUtc(180) + 'T12:00:00Z']);
      await app.init();
      const api = request(app.getHttpServer());
      const db = app.get(DatabaseService);
      const producao = app.get(ProducaoRepositoryDrizzle);
      const alertas = app.get(AlertaProducaoService);
      const token = (sub: string) => 'Bearer ' + sign({ sub, session_id: randomUUID() }, segredo);
      const funcionarioToken = token('auth-funcionario');
      const donoToken = token('auth-dono-b');
      const gerar = () => db.executarJobNaPropriedade(fazendaB, () => alertas.verificarQuedaProducao(fazendaB));
      const manual = () => api.post('/alertas/verificar/' + fazendaB).query({ nichos: 'PRODUCAO' })
        .set('Authorization', funcionarioToken).set('X-Organizacao-Id', orgB).expect(200);

      expect(await db.executarJobNaPropriedade(fazendaA, () => producao.titularParaJob(fazendaB))).toBeNull();
      expect(await db.executarComoUsuario({ idUsuario: donoB, idOrganizacao: orgB },
        () => producao.titularParaJob(fazendaB))).toBeNull();
      const [cron, resposta] = await Promise.all([gerar(), manual()]);
      expect([cron, resposta.body.alertas_criados].sort()).toEqual([0, 1]);
      expect(chamadasIa.mock.calls.map(([, opcoes]) => opcoes.headers['x-user-id']).sort())
        .toEqual(['auth-dono-b', 'auth-funcionario']);
      const listar = () => pool.query(`SELECT id_alerta, visto, prioridade, observacao FROM alertas
        WHERE tipo_evento_origem = 'QUEDA_PRODUCAO'`);
      const { rows } = await listar();
      expect(rows).toEqual([expect.objectContaining({ visto: false, prioridade: 'MEDIA', observacao: expect.stringContaining('Mastite') })]);
      const urlAlerta = '/alertas/' + rows[0].id_alerta;
      await api.patch(urlAlerta + '/visto').query({ status: true })
        .set('Authorization', funcionarioToken).set('X-Organizacao-Id', orgB).expect(200);
      await api.get(urlAlerta).set('Authorization', donoToken).set('X-Organizacao-Id', orgB)
        .expect(200).expect(({ body }) => expect(body.visto).toBe(false));
      await api.get(urlAlerta).set('Authorization', token('auth-dono-a')).set('X-Organizacao-Id', orgA).expect(404);
      expect(await gerar()).toBe(0);

      // O cálculo local usa os mesmos critérios de deduplicação, inclusive para alerta removido.
      await pool.query(`INSERT INTO dadoslactacao (id_lact,id_propriedade,id_bufala,id_ciclo_lactacao,dt_ordenha,qt_ordenha)
        SELECT gen_random_uuid(), $1, $2, $3, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date - dias, litros
        FROM (SELECT generate_series(8,17) dias, 10 litros UNION ALL SELECT generate_series(1,3), 5) ordenhas`,
      [fazendaB, idBufala, idCiclo]);
      chamadasIa.mockImplementation(() => throwError(() => ({ response: { status: 503 } })));
      await pool.query(`UPDATE alertas SET visto = true, deleted_at = now(), created_at = now() - interval '359 hours'
        WHERE id_alerta = $1`, [rows[0].id_alerta]);
      expect(await gerar()).toBe(0);
      await pool.query(`UPDATE alertas SET created_at = now() - interval '360 hours' WHERE id_alerta = $1`, [rows[0].id_alerta]);
      expect((await Promise.all([gerar(), gerar()])).sort()).toEqual([0, 1]);
      expect((await listar()).rows).toHaveLength(2);
    } finally {
      await app.close();
      await pool.query('DELETE FROM alertas WHERE animal_id = $1', [idBufala]);
      await pool.query('DELETE FROM dadoslactacao WHERE id_bufala = $1', [idBufala]);
      await pool.query('DELETE FROM ciclolactacao WHERE id_bufala = $1', [idBufala]);
      await pool.query('DELETE FROM bufalo WHERE id_bufalo = $1', [idBufala]);
    }
  });

  it('sincroniza a leitura entre sessões da mesma conta sem afetar outra conta nem duplicar o alerta', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const db = app.get(DatabaseService);
      const alertas = app.get(AlertasService);
      const origem = randomUUID();
      const gerar = () => db.executarJobNaPropriedade(fazendaB, () => alertas.criarRetornosSanitarios(fazendaB, [
        { idEventoOrigem: origem, animalId: animalB, dataAlerta: '2026-04-01T00:00:00Z', motivo: 'Retorno para testar leitura' },
      ]));
      expect(await gerar()).toBe(1);
      const { rows: [alerta] } = await pool.query(`
        UPDATE alertas SET updated_at = '2020-01-01T00:00:00Z' WHERE id_evento_origem = $1 RETURNING id_alerta
      `, [origem]);
      const id = alerta.id_alerta;
      const rota = '/alertas/' + id;
      const dispositivos = [
        { api: request.agent(app.getHttpServer()), token: 'Bearer ' + sign({ sub: 'auth-funcionario', session_id: randomUUID() }, segredo) },
        { api: request.agent(app.getHttpServer()), token: 'Bearer ' + sign({ sub: 'auth-funcionario', session_id: randomUUID() }, segredo) },
        { api: request.agent(app.getHttpServer()), token: 'Bearer ' + sign({ sub: 'auth-dono-b', session_id: randomUUID() }, segredo) },
      ];
      const [primeiro, segundo, outraConta] = dispositivos;
      const ler = (sessao: typeof primeiro, caminho = rota, org = orgB) =>
        sessao.api.get(caminho).set('Authorization', sessao.token).set('X-Organizacao-Id', org);
      const marcar = (sessao: typeof primeiro, status: boolean, org = orgB) =>
        sessao.api.patch(rota + '/visto').query({ status }).set('Authorization', sessao.token).set('X-Organizacao-Id', org);
      const delta = (sessao: typeof primeiro) => ler(sessao, '/sync/alertas')
        .query({ propriedadeId: fazendaB, updated_at: '2025-01-01T00:00:00Z' });

      await ler(segundo).expect(200).expect(({ body }) => expect(body.visto).toBe(false));
      await marcar(primeiro, true, orgA).expect(404);
      await ler(segundo, rota, orgA).expect(404);
      await Promise.all([marcar(primeiro, true).expect(200), marcar(segundo, true).expect(200)]);
      await ler(segundo).expect(200).expect(({ body }) => expect(body.visto).toBe(true));
      await ler(outraConta).expect(200).expect(({ body }) => expect(body.visto).toBe(false));

      for (const caminho of ['/alertas', '/alertas/propriedade/' + fazendaB, '/alertas/animal/' + animalB]) {
        const { body: pendentes } = await ler(segundo, caminho).query({ limit: 100 }).expect(200);
        const { body: todos } = await ler(segundo, caminho).query({ incluirVistos: true, limit: 100 }).expect(200);
        expect(pendentes.data.some(item => item.idAlerta === id)).toBe(false);
        expect(todos.data).toContainEqual(expect.objectContaining({ idAlerta: id, visto: true }));
        expect(todos.meta.total).toBe(pendentes.meta.total + 1);
        await ler(outraConta, caminho).query({ limit: 100 }).expect(200).expect(({ body }) =>
          expect(body.data).toContainEqual(expect.objectContaining({ idAlerta: id, visto: false })));
      }
      await delta(segundo).expect(200).expect(({ body }) =>
        expect(body).toContainEqual(expect.objectContaining({ idAlerta: id, visto: true })));
      await delta(outraConta).expect(200).expect(({ body }) => expect(body.some(item => item.idAlerta === id)).toBe(false));
      await ler(segundo, `/sync/${fazendaB}/alertas`).expect(200).expect(({ body }) =>
        expect(body.data).toContainEqual(expect.objectContaining({ id, visto: true })));

      const leituras = () => db.db.execute(sql`SELECT id_usuario FROM alertaleitura WHERE id_alerta = ${id}`);
      expect((await db.executarComoUsuario({ idUsuario: funcionario, idOrganizacao: orgB }, leituras)).rows)
        .toEqual([{ id_usuario: funcionario }]);
      expect((await db.executarComoUsuario({ idUsuario: funcionario, idOrganizacao: orgA }, leituras)).rows).toEqual([]);
      expect((await db.executarComoUsuario({ idUsuario: donoB, idOrganizacao: orgB }, leituras)).rows).toEqual([]);
      await expect(db.executarComoUsuario({ idUsuario: donoB, idOrganizacao: orgB }, () => db.db.execute(sql`
        INSERT INTO alertaleitura (id_alerta,id_usuario,visto) VALUES (${id},${funcionario},false)
      `))).rejects.toMatchObject({ cause: { code: '42501' } });

      expect(await Promise.all([gerar(), gerar()])).toEqual([0, 0]);
      expect((await pool.query('SELECT visto FROM alertas WHERE id_evento_origem = $1', [origem])).rows).toEqual([{ visto: false }]);
      await marcar(outraConta, true).expect(200);
      await marcar(primeiro, false).expect(200).expect(({ body }) => expect(body.visto).toBe(false));
      await delta(segundo).expect(200).expect(({ body }) =>
        expect(body).toContainEqual(expect.objectContaining({ idAlerta: id, visto: false })));
      await ler(outraConta).expect(200).expect(({ body }) => expect(body.visto).toBe(true));
      await outraConta.api.delete(rota).set('Authorization', outraConta.token).set('X-Organizacao-Id', orgB).expect(204);
      await marcar(segundo, true).expect(404);
      await delta(segundo).expect(200).expect(({ body }) =>
        expect(body).toContainEqual(expect.objectContaining({ idAlerta: id, deletedAt: expect.any(String) })));

      const manual = {
        id_propriedade: fazendaB, motivo: 'Teste de criação e leitura', nicho: NichoAlerta.MANEJO,
        data_alerta: '2026-04-01T00:00:00Z', tipo_evento_origem: 'TESTE_LEITURA', id_evento_origem: randomUUID(),
      };
      const { body: criado } = await primeiro.api.post('/alertas').set('Authorization', primeiro.token)
        .set('X-Organizacao-Id', orgB).send({ ...manual, visto: true }).expect(201);
      expect(criado.visto).toBe(true);
      await ler(outraConta, '/alertas/' + criado.idAlerta).expect(200).expect(({ body }) => expect(body.visto).toBe(false));
      await expect(db.executarJobNaPropriedade(fazendaB, () => alertas.createIfNotExists(manual)))
        .resolves.toMatchObject({ idAlerta: criado.idAlerta });
      expect((await pool.query('SELECT id_alerta FROM alertas WHERE id_evento_origem = $1', [manual.id_evento_origem])).rows)
        .toEqual([{ id_alerta: criado.idAlerta }]);
    } finally {
      await app.close();
    }
  }, 20000);

  it('impõe RLS em leituras e escritas e limpa o contexto quando a conexão volta ao pool', async () => {
    const database = new DatabaseService(new ConfigService({ DATABASE_URL: urlApi.href }));
    await database.onModuleInit();
    try {
      const listarBufalos = () => database.db.execute(sql`SELECT id_propriedade FROM bufalo`);
      const contextoA = { idUsuario: gerente, idOrganizacao: orgA };

      expect((await listarBufalos()).rows).toEqual([]);
      const pid = await database.executarComoUsuario(contextoA, async () => {
        expect((await listarBufalos()).rows).toEqual([{ id_propriedade: fazendaA }]);
        expect((await database.db.execute(sql`SELECT id_propriedade FROM lote`)).rows)
          .toEqual([{ id_propriedade: fazendaA }]);
        await expect(database.db.execute(sql`INSERT INTO grupo(id_propriedade) VALUES (${fazendaB})`))
          .rejects.toMatchObject({ cause: { code: '42501' } });
        // Linhas válidas de uma importação continuam graváveis após uma falha isolada.
        expect((await database.db.execute(sql`INSERT INTO grupo(id_propriedade) VALUES (${fazendaA})`)).rowCount).toBe(1);
        expect((await database.db.execute(sql`UPDATE lote SET nome_lote = 'Lote A revisado' WHERE id_propriedade = ${fazendaA}`)).rowCount)
          .toBe(1);
        expect((await database.db.execute(sql`UPDATE lote SET nome_lote = 'Invisível' WHERE id_propriedade = ${fazendaB}`)).rowCount)
          .toBe(0);
        return (await database.db.execute(sql`SELECT pg_backend_pid() AS pid`)).rows[0].pid;
      });
      await expect(database.executarComoUsuario(contextoA,
        () => database.db.execute(sql`INSERT INTO grupo(id_propriedade) VALUES (${fazendaB})`)))
        .rejects.toMatchObject({ cause: { code: '42501' } });
      await expect(database.executarComoUsuario(contextoA,
        () => database.db.execute(sql`UPDATE lote SET id_propriedade = ${fazendaB} WHERE id_propriedade = ${fazendaA}`)))
        .rejects.toMatchObject({ cause: { code: '42501' } });

      await expect(database.executarComoUsuario(contextoA, () => database.db.transaction(async tx => {
        await tx.execute(sql`UPDATE lote SET nome_lote = 'Reverter' WHERE id_propriedade = ${fazendaA}`);
        await tx.execute(sql`INSERT INTO grupo(id_propriedade) VALUES (${fazendaB})`);
      }))).rejects.toMatchObject({ cause: { code: '42501' } });
      expect((await pool.query('SELECT nome_lote FROM lote WHERE id_propriedade = $1', [fazendaA])).rows)
        .toEqual([{ nome_lote: 'Lote A revisado' }]);

      const fora = await database.db.execute(sql`
        SELECT pg_backend_pid() AS pid, nullif(current_setting('buffs.organizacao_id', true), '') AS organizacao
      `);
      expect(fora.rows).toEqual([{ pid, organizacao: null }]);
      expect((await listarBufalos()).rows).toEqual([]);

      const [a, b] = await Promise.all([
        database.executarComoUsuario(contextoA, listarBufalos),
        database.executarComoUsuario({ idUsuario: gerente, idOrganizacao: orgB }, listarBufalos),
      ]);
      expect(a.rows).toEqual([{ id_propriedade: fazendaA }]);
      expect(b.rows).toEqual([{ id_propriedade: fazendaB }]);

      await database.executarComoUsuario({ idUsuario: gerente, idOrganizacao: null }, async () => {
        expect((await listarBufalos()).rows).toEqual([]);
      });
      await database.executarJobNaPropriedade(fazendaB, async () => {
        expect((await listarBufalos()).rows).toEqual([{ id_propriedade: fazendaB }]);
        expect((await database.db.execute(sql`SELECT id_propriedade FROM grupo`)).rows)
          .toEqual([{ id_propriedade: fazendaB }]);
        await expect(database.db.execute(sql`
          UPDATE bufalo SET id_propriedade = ${fazendaA} WHERE id_bufalo = ${animalB}
        `)).rejects.toMatchObject({ cause: { code: '42501' } });
      });
      expect((await listarBufalos()).rows).toEqual([]);

      let liberar!: () => void;
      let leituraAtrasada!: Promise<unknown>;
      const depoisDaTransacao = new Promise<void>(resolve => { liberar = resolve; });
      await database.executarComoUsuario(contextoA, async () => {
        leituraAtrasada = depoisDaTransacao.then(listarBufalos);
      });
      liberar();
      await expect(leituraAtrasada).rejects.toThrow('O contexto PostgreSQL já foi encerrado.');
    } finally {
      await database.onModuleDestroy();
    }
  });

  it('aplica o cargo local e preserva os vínculos e a identidade após o desligamento', async () => {
    await vinculos.atualizarCargoDoVinculo(donoB, gerente, fazendaB, Cargo.FUNCIONARIO);
    await expect(auth.exigirCargoNaPropriedade(gerente, fazendaB, [Cargo.GERENTE])).rejects.toThrow(ForbiddenException);
    await expect(vinculos.desligarFuncionario(gerente, funcionario, fazendaB)).rejects.toThrow(ForbiddenException);
    await expect(vinculos.atualizarCargoDoVinculo(gerente, funcionario, fazendaA, Cargo.GERENTE)).rejects.toThrow(ForbiddenException);
    await expect(vinculos.desligarFuncionario(gerente, gerente, fazendaA)).rejects.toThrow(ForbiddenException);
    await expect(vinculos.desligarFuncionario(donoA, funcionario, removida)).rejects.toThrow(NotFoundException);

    await vinculos.atualizarCargoDoVinculo(gerente, funcionario, fazendaA, Cargo.FUNCIONARIO);
    expect(Object.fromEntries(await auth.getCargosPorPropriedade(funcionario))).toEqual({
      [fazendaA]: Cargo.FUNCIONARIO, [fazendaB]: Cargo.VETERINARIO,
    });
    expect(await vinculos.listarUsuariosPorPropriedade(fazendaA)).toContainEqual(expect.objectContaining({ idUsuario: funcionario, cargo: Cargo.FUNCIONARIO }));

    await vinculos.desligarFuncionario(gerente, funcionario, fazendaA);
    await expect(auth.validatePropriedadeAccess(funcionario, fazendaA)).rejects.toThrow(NotFoundException);
    expect(await auth.getUserPropriedades(funcionario)).toEqual([fazendaB]);
    const perfil = await pool.query('SELECT auth_id, cargo FROM usuario WHERE id_usuario = $1', [funcionario]);
    expect(perfil.rows).toEqual([{ auth_id: 'auth-funcionario', cargo: Cargo.VETERINARIO }]);
  });

  it('grava perfil e vínculo juntos e reverte o perfil se o vínculo falhar', async () => {
    const perfil = await vinculos.criarFuncionario(donoA, fazendaA, { authId: 'novo', nome: 'Novo' }, Cargo.GERENTE);
    expect(await auth.getCargosPorPropriedade(perfil.idUsuario)).toEqual(new Map([[fazendaA, Cargo.GERENTE]]));
    await pool.query("ALTER TABLE usuariopropriedade ADD CONSTRAINT teste_falha_vinculo CHECK (id_propriedade <> '" + fazendaRollback + "')");
    await expect(vinculos.criarFuncionario(donoA, fazendaRollback, { authId: 'reverter', nome: 'Reverter' }, Cargo.FUNCIONARIO)).rejects.toThrow();
    expect((await pool.query("SELECT 1 FROM usuario WHERE auth_id = 'reverter'")).rowCount).toBe(0);
  });

  it('vincula um membro a outra fazenda da mesma organização e revoga somente os vínculos da organização removida', async () => {
    const a = await escopo.resolver(donoA, orgA);
    await contextoOrganizacao.run(a, async () => {
      await expect(vinculos.vincularFuncionario(donoA, donoB, fazendaRollback, Cargo.VETERINARIO))
        .rejects.toThrow(NotFoundException);
      await vinculos.vincularFuncionario(donoA, funcionario, fazendaA, Cargo.VETERINARIO);
      await expect(vinculos.vincularFuncionario(donoA, funcionario, fazendaA, Cargo.FUNCIONARIO))
        .rejects.toThrow(ConflictException);
      expect(await auth.getCargosPorPropriedade(funcionario)).toEqual(new Map([[fazendaA, Cargo.VETERINARIO]]));
    });
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const db = app.get(DatabaseService);
      const transporte = { get: jest.fn().mockReturnValue(of({ data: {} })) };
      const ia = new IaClient(transporte as any, new ConfigService({ IA_INTERNAL_KEY: 'chave-local' }), db);
      const consultarIa = (org: string, propriedade: string) => db.executarComoUsuario(
        { idUsuario: funcionario, idOrganizacao: org },
        () => ia.consultar({ rota: '/quedas/' + propriedade as `/${string}`, usuario: 'auth-funcionario', propriedade }),
      );
      const membro = 'Bearer ' + sign({ sub: 'auth-funcionario' }, segredo);
      const gerenteToken = 'Bearer ' + sign({ sub: 'auth-gerente' }, segredo);
      const dono = 'Bearer ' + sign({ sub: 'auth-dono-a' }, segredo);
      const membros = '/organizacoes/membros';
      const outroDono = 'Bearer ' + sign({ sub: 'auth-dono-b' }, segredo);
      const rotaPerfil = '/usuarios/' + funcionario;
      await api.get(rotaPerfil).set('Authorization', dono).set('X-Organizacao-Id', orgA).expect(200);
      const enderecoDaFazenda = randomUUID();
      await pool.query("INSERT INTO endereco (id_endereco,cidade,id_criador) VALUES ($1,'Campinas',$2)", [enderecoDaFazenda, donoA]);
      await pool.query('UPDATE propriedade SET id_endereco = $1 WHERE id_propriedade = $2', [enderecoDaFazenda, fazendaA]);
      await pool.query('UPDATE usuario SET id_endereco = $1 WHERE id_usuario = $2', [enderecoDaFazenda, funcionario]);
      await api.get('/usuarios/me').set('Authorization', membro).expect(200)
        .expect(({ body }) => expect(body.endereco).toMatchObject({ id_endereco: enderecoDaFazenda }));
      await api.get('/propriedades/' + fazendaA).set('Authorization', membro).set('X-Organizacao-Id', orgA).expect(200);
      await api.delete(membros + '/' + funcionario).set('Authorization', gerenteToken).set('X-Organizacao-Id', orgA).expect(403);
      await consultarIa(orgA, fazendaA);
      await expect(consultarIa(orgA, fazendaB)).rejects.toThrow(ForbiddenException);
      expect(transporte.get).toHaveBeenCalledTimes(1);
      await api.delete(membros + '/' + funcionario).set('Authorization', dono).set('X-Organizacao-Id', orgA).expect(204);
      await expect(consultarIa(orgA, fazendaA)).rejects.toThrow(ForbiddenException);
      await consultarIa(orgB, fazendaB);
      expect(transporte.get).toHaveBeenCalledTimes(2);
      expect(transporte.get.mock.calls.map(([, opcoes]) => opcoes.headers['x-organizacao-id'])).toEqual([orgA, orgB]);
      await api.get(rotaPerfil).set('Authorization', dono).set('X-Organizacao-Id', orgA).expect(404);
      await api.get(rotaPerfil).set('Authorization', outroDono).set('X-Organizacao-Id', orgB).expect(200);
      await api.get('/propriedades/' + fazendaA).set('Authorization', membro).set('X-Organizacao-Id', orgA).expect(403);
      await api.get('/propriedades/' + fazendaB).set('Authorization', membro).expect(200);
      await api.get('/usuarios/me').set('Authorization', membro).expect(200)
        .expect(({ body }) => expect(body.endereco).toBeNull());
      await api.get('/organizacoes').set('Authorization', membro).expect(200)
        .expect(({ body }) => expect(body.map(item => item.idOrganizacao)).toEqual([orgB]));
    } finally {
      await app.close();
    }
    const database = new DatabaseService(new ConfigService({ DATABASE_URL: urlApi.href }));
    await database.onModuleInit();
    try {
      await database.executarComoUsuario({ idUsuario: funcionario, idOrganizacao: orgA }, async () => {
        expect((await database.db.execute(sql`SELECT id_propriedade FROM bufalo`)).rows).toEqual([]);
      });
    } finally {
      await database.onModuleDestroy();
    }
    await expect(escopo.resolver(funcionario, orgA)).rejects.toThrow(ForbiddenException);
    expect(await escopo.resolver(funcionario, undefined)).toEqual({ idUsuario: funcionario, idOrganizacao: orgB });
    expect(await auth.getUserPropriedades(funcionario)).toEqual([fazendaB]);
  });

  it('aceita um convite uma vez e revoga só os vínculos da organização convidante', async () => {
    const segredo = 'segredo-local-de-teste';
    const senha = 'senha-local-da-fase-dois';
    const identidades = new Map<string, { id: string; email: string; identities: object[] }>();
    const supabase = {
      createAuthClient: () => ({
        auth: {
          signUp: async ({ email }: { email: string }) => {
            const user = { id: randomUUID(), email, identities: [{}] };
            identidades.set(email, user);
            return { data: { user, session: null }, error: null };
          },
          signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
            const user = identidades.get(email);
            if (!user || password !== senha) return { data: null, error: { message: 'Credenciais inválidas' } };
            const accessToken = sign({ sub: user.id }, segredo, { expiresIn: '15m' });
            return { data: { user, session: { access_token: accessToken } }, error: null };
          },
        },
      }),
    };
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue(supabase)
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const db = app.get(DatabaseService);
      const { rows: [papel] } = await db.db.execute(sql`
        SELECT current_user AS login, session_user AS sessao, row_security_active('alertas') AS rls
      `);
      expect(papel).toEqual({ login: loginApi, sessao: loginApi, rls: true });

      const api = request(app.getHttpServer());
      const entrar = async (email: string) => {
        const { body } = await api.post('/auth/signin').send({ email, password: senha }).expect(201);
        return 'Bearer ' + body.access_token;
      };
      const criarFazenda = async (token: string, nome: string, cnpj: string) => {
        const { body: endereco } = await api.post('/enderecos').set('Authorization', token)
          .send({ pais: 'Brasil', estado: 'PA', cidade: 'Belém' }).expect(201);
        const { body: fazenda } = await api.post('/propriedades').set('Authorization', token)
          .send({ nome, cnpj, idEndereco: endereco.idEndereco }).expect(201);
        return { token, propriedade: fazenda.idPropriedade as string, organizacao: fazenda.idOrganizacao as string };
      };
      const cadastrarFazenda = async (nome: string, cnpj: string) => {
        const email = `fase2-${nome.toLowerCase()}@teste.example`;
        await api.post('/auth/signup-proprietario').send({ email, nome, password: senha }).expect(201);
        return criarFazenda(await entrar(email), nome, cnpj);
      };
      const a = await cadastrarFazenda('Fazenda-A', '10.000.001/0001-01');
      const b = await cadastrarFazenda('Fazenda-B', '10.000.002/0001-01');
      const b2 = await criarFazenda(b.token, 'Fazenda-B2', '10.000.003/0001-01');
      const b3 = await criarFazenda(b.token, 'Fazenda-B3', '10.000.004/0001-01');
      expect(a.organizacao).not.toBe(b.organizacao);
      expect([b2.organizacao, b3.organizacao]).toEqual([b.organizacao, b.organizacao]);

      const dadosAlerta = { nicho: 'MANEJO', data_alerta: '2026-01-01', motivo: 'Inspeção da fazenda' };
      const criarAlerta = async (destino: typeof a) => {
        const { body } = await api.post('/alertas').set('Authorization', destino.token)
          .send({ ...dadosAlerta, id_propriedade: destino.propriedade }).expect(201);
        return body.idAlerta as string;
      };
      const alertaLocalA = await criarAlerta(a);
      const alertaLocalB = await criarAlerta(b);

      await api.get('/propriedades').set('Authorization', a.token).set('X-Organizacao-Id', b.organizacao).expect(403);
      await api.get('/alertas/' + alertaLocalB).set('Authorization', a.token).expect(404);
      await api.post('/alertas').set('Authorization', a.token)
        .send({ ...dadosAlerta, id_propriedade: b.propriedade }).expect(404);
      await api.patch('/alertas/' + alertaLocalB + '/visto?status=true').set('Authorization', a.token).expect(404);
      await api.delete('/alertas/' + alertaLocalB).set('Authorization', a.token).expect(404);
      await api.get('/alertas/' + alertaLocalB).set('Authorization', b.token).expect(200)
        .expect(({ body }) => expect(body.visto).toBe(false));

      const email = 'fase2-equipe@teste.example';
      const { body: cadastro } = await api.post('/auth/signup-funcionario').set('Authorization', a.token)
        .send({ email, password: senha, nome: 'Equipe de teste', cargo: Cargo.FUNCIONARIO, idPropriedade: a.propriedade })
        .expect(201);
      const membro = cadastro.user.idUsuario;
      const tokenMembro = await entrar(email);

      const convites = '/organizacoes/convites';
      const propriedades = [
        { idPropriedade: b.propriedade, cargo: Cargo.FUNCIONARIO },
        { idPropriedade: b2.propriedade, cargo: Cargo.VETERINARIO },
      ];
      const emitir = (token: string) => api.post(convites).set('Authorization', token);
      const aceitar = (id: string, token: string) =>
        api.post(`${convites}/${id}/aceitar`).set('Authorization', token);
      const listarConvites = (token: string) => api.get(convites).set('Authorization', token);
      const historico = (destino: typeof a, token = destino.token) => api.get('/organizacoes/auditoria')
        .set('Authorization', token).set('X-Organizacao-Id', destino.organizacao).query({ limit: 100 });
      const { rows: [{ id_dono: administradorB }] } = await pool.query(
        'SELECT id_dono FROM propriedade WHERE id_propriedade = $1', [b.propriedade],
      );
      const escopoAdminB = { idUsuario: administradorB as string, idOrganizacao: b.organizacao };

      await expect(db.executarComoUsuario(escopoAdminB, () => db.db.transaction(async tx => {
        const { rows: [gerado] } = await tx.execute<{ id_convite: string }>(sql`
          SELECT id_convite FROM buffs_emitir_convite(${membro}::uuid, ARRAY[${b.propriedade}::uuid],
            ARRAY['FUNCIONARIO'::varchar])
        `);
        await tx.execute(sql`SET CONSTRAINTS ALL IMMEDIATE`);
        const { rows } = await tx.execute(sql`
          SELECT tipo FROM auditoriaorganizacao WHERE id_convite = ${gerado.id_convite}
        `);
        expect(rows).toEqual([{ tipo: 'CONVITE_EMITIDO' }]);
        throw new Error('Reverter convite');
      }))).rejects.toThrow('Reverter convite');
      await historico(b).expect(200).expect(({ body }) =>
        expect(body.filter(evento => evento.idUsuario === membro)).toEqual([]));
      await listarConvites(tokenMembro).expect(200).expect([]);

      await emitir(tokenMembro).send({ idUsuario: randomUUID(), propriedades }).expect(403);
      await emitir(b.token).send({ idUsuario: membro, propriedades: [
        propriedades[0], { idPropriedade: a.propriedade, cargo: Cargo.FUNCIONARIO },
      ] }).expect(403);
      await emitir(b.token).send({ idUsuario: membro, propriedades: [
        { idPropriedade: b.propriedade, cargo: Cargo.PROPRIETARIO },
      ] }).expect(400);
      await emitir(b.token).send({ idUsuario: membro, propriedades: [propriedades[0], propriedades[0]] }).expect(400);
      await emitir(b.token).send({ idUsuario: randomUUID(), propriedades }).expect(404);

      const { body: vencido } = await emitir(b.token).send({ idUsuario: membro, propriedades }).expect(201);
      await pool.query('UPDATE propriedade SET deleted_at = now() WHERE id_propriedade = $1', [b2.propriedade]);
      await aceitar(vencido.idConvite, tokenMembro).expect(403);
      await api.get('/propriedades/' + b.propriedade).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(403);
      await pool.query('UPDATE propriedade SET deleted_at = NULL WHERE id_propriedade = $1', [b2.propriedade]);
      await pool.query("UPDATE conviteorganizacao SET expira_em = now() - interval '1 second' WHERE id_convite = $1", [vencido.idConvite]);
      await aceitar(vencido.idConvite, tokenMembro).expect(410);
      await listarConvites(tokenMembro).expect(200).expect([]);
      const { body: convite } = await emitir(b.token).send({ idUsuario: membro, propriedades }).expect(201);
      await emitir(b.token).send({ idUsuario: membro, propriedades }).expect(409);
      await listarConvites(a.token).expect(200).expect([]);
      await aceitar(convite.idConvite, a.token).expect(404);
      await listarConvites(tokenMembro).expect(200).expect(({ body }) => {
        expect(body).toEqual([expect.objectContaining({
          idConvite: convite.idConvite, idOrganizacao: b.organizacao, nomeOrganizacao: 'Fazenda-B',
          propriedades: propriedades.map((item, i) => ({ ...item, nome: i === 0 ? 'Fazenda-B' : 'Fazenda-B2' })),
        })]);
      });
      await api.get('/propriedades/' + b.propriedade).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(403);
      const bloqueio = await pool.connect();
      let esperandoAceite = 0;
      await bloqueio.query('BEGIN');
      await bloqueio.query('SELECT 1 FROM usuario WHERE id_usuario = $1 FOR NO KEY UPDATE', [membro]);
      const requisicoes = Promise.all([aceitar(convite.idConvite, tokenMembro), aceitar(convite.idConvite, tokenMembro)]);
      try {
        for (let tentativa = 0; tentativa < 100; tentativa++) {
          const { rows: [atividade] } = await pool.query(`
            SELECT count(*)::int AS total FROM pg_stat_activity
            WHERE usename = $1 AND wait_event_type = 'Lock' AND query LIKE '%buffs_aceitar_convite%'
          `, [loginApi]);
          esperandoAceite = atividade.total;
          if (esperandoAceite === 2) break;
          await esperar(20);
        }
      } finally {
        try {
          await bloqueio.query('ROLLBACK');
        } finally {
          bloqueio.release();
        }
      }
      const respostas = await requisicoes;
      expect(esperandoAceite).toBe(2);
      expect(respostas.map(r => r.status).sort((x, y) => x - y)).toEqual([200, 409]);
      expect(respostas.find(r => r.status === 200)?.body).toEqual({ idOrganizacao: b.organizacao });
      await listarConvites(tokenMembro).expect(200).expect([]);
      await historico(b, tokenMembro).expect(403);
      await historico(b, a.token).expect(403);
      await historico(b).expect(200).expect(({ body }) => {
        expect(body.every(evento => evento.idOrganizacao === b.organizacao)).toBe(true);
        const aceites = body.filter(evento => evento.idConvite === convite.idConvite && evento.tipo === 'CONVITE_ACEITO');
        expect(aceites).toEqual([expect.objectContaining({
          idAtor: membro,
          idUsuario: membro,
          propriedades: expect.arrayContaining(propriedades),
        })]);
        expect(body).toContainEqual(expect.objectContaining({
          tipo: 'CONVITE_EMITIDO', idConvite: convite.idConvite, idAtor: administradorB,
        }));
      });
      await historico(a).expect(200).expect(({ body }) => {
        expect(body.every(evento => evento.idOrganizacao === a.organizacao)).toBe(true);
        expect(body.some(evento => evento.idConvite === convite.idConvite)).toBe(false);
      });
      await db.executarComoUsuario(escopoAdminB, async () => {
        const { rows } = await db.db.execute(sql`SELECT DISTINCT id_organizacao FROM auditoriaorganizacao`);
        expect(rows).toEqual([{ id_organizacao: b.organizacao }]);
        await expect(db.db.execute(sql`DELETE FROM auditoriaorganizacao`))
          .rejects.toMatchObject({ cause: { code: '42501' } });
      });
      await db.executarComoUsuario({ idUsuario: membro, idOrganizacao: b.organizacao }, async () => {
        expect((await db.db.execute(sql`SELECT id_evento FROM auditoriaorganizacao`)).rows).toEqual([]);
      });
      const { rows: cargos } = await pool.query(
        'SELECT id_propriedade AS "idPropriedade", cargo FROM usuariopropriedade WHERE id_organizacao=$1 AND id_usuario=$2',
        [b.organizacao, membro],
      );
      expect(cargos).toHaveLength(2);
      expect(cargos).toEqual(expect.arrayContaining(propriedades));
      await api.get('/propriedades/' + b2.propriedade).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(200);
      await api.get('/propriedades/' + b3.propriedade).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(404);

      const sync = '/sync/alertas';
      await api.get(sync).query({ propriedadeId: a.propriedade }).set('Authorization', tokenMembro).expect(400);
      await Promise.all([
        api.get(sync).query({ propriedadeId: a.propriedade }).set('Authorization', tokenMembro).set('X-Organizacao-Id', a.organizacao)
          .expect(200).expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idAlerta: alertaLocalA })])),
        api.get(sync).query({ propriedadeId: b.propriedade }).set('Authorization', tokenMembro).set('X-Organizacao-Id', b.organizacao)
          .expect(200).expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idAlerta: alertaLocalB })])),
      ]);
      await api.get(sync).query({ propriedadeId: b.propriedade }).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', a.organizacao).expect(404);

      const membros = '/organizacoes/membros';
      const listarMembros = (destino: typeof a) => api.get(membros)
        .set('Authorization', destino.token).set('X-Organizacao-Id', destino.organizacao);
      const vinculoLocal = `/usuarios/funcionarios/${membro}/propriedade/`;
      const cargoLocal = `/usuarios/${membro}/cargo`;
      const listarEquipe = (idPropriedade: string) => api.get('/usuarios/funcionarios/propriedade/' + idPropriedade)
        .set('Authorization', tokenMembro).set('X-Organizacao-Id', b.organizacao);
      const conferirVinculos = async (destino: typeof a, vinculosEsperados: Array<{ idPropriedade: string; nome: string; cargo: Cargo }>) => {
        await api.get(membros).set('Authorization', destino.token).set('X-Organizacao-Id', destino.organizacao)
          .expect(200).expect(({ body }) => expect(body).toContainEqual({
            idUsuario: membro, cargo: 'MEMBRO', propriedades: vinculosEsperados,
          }));
      };
      const vinculoB1 = { idPropriedade: b.propriedade, nome: 'Fazenda-B', cargo: Cargo.FUNCIONARIO };
      const vinculoB2 = { idPropriedade: b2.propriedade, nome: 'Fazenda-B2', cargo: Cargo.VETERINARIO };
      const vinculoA = { idPropriedade: a.propriedade, nome: 'Fazenda-A', cargo: Cargo.FUNCIONARIO };
      await api.post(vinculoLocal + b3.propriedade).set('Authorization', b.token)
        .send({ cargo: Cargo.FUNCIONARIO }).expect(201);
      await pool.query('UPDATE propriedade SET deleted_at = now() WHERE id_propriedade = $1', [b3.propriedade]);
      await conferirVinculos(a, [vinculoA]);
      await conferirVinculos(b, [vinculoB1, vinculoB2]);
      await api.get(membros).set('Authorization', b.token).expect(200).expect(({ body }) => {
        expect(body.find(item => item.cargo === 'ADMIN').propriedades).toEqual([
          { ...vinculoB1, cargo: Cargo.PROPRIETARIO }, { ...vinculoB2, cargo: Cargo.PROPRIETARIO },
        ]);
      });
      await api.get(membros).set('Authorization', tokenMembro).set('X-Organizacao-Id', b.organizacao).expect(403);
      await api.get(membros).set('Authorization', a.token).set('X-Organizacao-Id', b.organizacao).expect(403);

      // A página preserva os itens e a ordem da listagem anterior, incluindo os vínculos de outras fazendas locais.
      const { body: legado } = await listarMembros(b).expect(200);
      const { body: primeira } = await listarMembros(b).query({ cursor: 'inicio', limit: 1 }).expect(200);
      expect(primeira).toEqual({ data: legado.slice(0, 1), proximoCursor: legado[0].idUsuario });
      await listarMembros(b).query({ cursor: primeira.proximoCursor, limit: 1 }).expect(200)
        .expect(({ body }) => expect(body).toEqual({ data: legado.slice(1), proximoCursor: null }));
      const filtroB = { idPropriedade: b.propriedade, cargoOrganizacao: 'MEMBRO', cargoPropriedade: 'FUNCIONARIO' };
      const itemMembro = legado.find(item => item.idUsuario === membro);
      await listarMembros(b).query(filtroB).expect(200)
        .expect(({ body }) => expect(body).toEqual({ data: [itemMembro], proximoCursor: null }));
      await listarMembros(b).query({ idPropriedade: b.propriedade, cargoOrganizacao: 'ADMIN', cargoPropriedade: 'PROPRIETARIO' })
        .expect(200).expect(({ body }) => expect(body.data).toEqual(legado.filter(item => item.cargo === 'ADMIN')));
      for (const filtros of [
        { ...filtroB, cargoPropriedade: 'VETERINARIO' },
        { ...filtroB, idPropriedade: b3.propriedade },
        { ...filtroB, idPropriedade: a.propriedade },
      ]) {
        await listarMembros(b).query(filtros).expect(200).expect({ data: [], proximoCursor: null });
      }
      await listarMembros(b).query({ cargoPropriedade: 'VETERINARIO', cursor: membro, idPropriedade: b.propriedade })
        .expect(400);
      await listarMembros(b).query({ cargoOrganizacao: 'INEXISTENTE' }).expect(400);
      await listarMembros(b).query({ cursor: 'invalido' }).expect(400);
      await listarMembros(b).query({ limit: 101 }).expect(400);
      await listarMembros({ ...b, token: tokenMembro }).query({ cursor: 'inicio' }).expect(403);
      const consultaSemGuard = () => db.db.execute(sql`SELECT * FROM buffs_paginar_membros_propriedades(
        NULL::uuid, NULL::varchar, NULL::varchar, NULL::uuid, 2
      )`);
      await expect(db.executarComoUsuario({ idUsuario: membro, idOrganizacao: b.organizacao }, consultaSemGuard))
        .rejects.toMatchObject({ cause: { code: '42501' } });
      await expect(db.executarComoUsuario({ idUsuario: administradorB, idOrganizacao: null }, consultaSemGuard))
        .rejects.toMatchObject({ cause: { code: '42501' } });

      const { rows: [{ id_dono: administradorA }] } = await pool.query(
        'SELECT id_dono FROM propriedade WHERE id_propriedade = $1', [a.propriedade],
      );
      await listarMembros(b).query({ cursor: administradorA }).expect(400);
      await pool.query("INSERT INTO usuarioorganizacao (id_organizacao, id_usuario, cargo) VALUES ($1,$2,'ADMIN')",
        [b.organizacao, administradorA]);
      try {
        await conferirVinculos({ ...b, token: a.token }, [vinculoB1, vinculoB2]);
        await api.get(membros).set('Authorization', a.token).set('X-Organizacao-Id', b.organizacao).expect(200)
          .expect(({ body }) => expect(body).toContainEqual({
            idUsuario: administradorA, cargo: 'ADMIN', propriedades: [],
          }));
        await listarMembros({ ...b, token: a.token }).query({ cargoOrganizacao: 'ADMIN' }).expect(200)
          .expect(({ body }) => expect(body.data).toContainEqual({
            idUsuario: administradorA, cargo: 'ADMIN', propriedades: [],
          }));
        await listarMembros(a).query({ idPropriedade: b.propriedade }).expect(200).expect({ data: [], proximoCursor: null });
        await api.patch(cargoLocal).set('Authorization', a.token).set('X-Organizacao-Id', b.organizacao)
          .send({ idPropriedade: b.propriedade, cargo: Cargo.GERENTE }).expect(404);
      } finally {
        await pool.query('DELETE FROM usuarioorganizacao WHERE id_organizacao = $1 AND id_usuario = $2',
          [b.organizacao, administradorA]);
      }

      await listarEquipe(b.propriedade).expect(403);
      await expect(db.executarComoUsuario(escopoAdminB, () => db.db.transaction(async tx => {
        await tx.execute(sql`
          UPDATE usuariopropriedade SET cargo = 'VETERINARIO'
          WHERE id_usuario = ${membro} AND id_propriedade = ${b.propriedade}
        `);
        const { rows } = await tx.execute(sql`
          SELECT cargo_anterior, cargo_novo FROM auditoriaorganizacao
          WHERE id_usuario = ${membro} AND id_propriedade = ${b.propriedade} AND tipo = 'CARGO_PROPRIEDADE_ALTERADO'
        `);
        expect(rows).toEqual([{ cargo_anterior: 'FUNCIONARIO', cargo_novo: 'VETERINARIO' }]);
        throw new Error('Reverter cargo');
      }))).rejects.toThrow('Reverter cargo');
      await conferirVinculos(b, [vinculoB1, vinculoB2]);
      await historico(b).expect(200).expect(({ body }) =>
        expect(body.some(evento => evento.idUsuario === membro && evento.tipo === 'CARGO_PROPRIEDADE_ALTERADO')).toBe(false));

      await api.patch(cargoLocal).set('Authorization', b.token)
        .send({ idPropriedade: b.propriedade, cargo: Cargo.GERENTE }).expect(200);
      await listarMembros(b).query(filtroB).expect(200).expect({ data: [], proximoCursor: null });
      await listarMembros(b).query({ ...filtroB, cargoPropriedade: 'GERENTE' }).expect(200)
        .expect(({ body }) => expect(body.data).toEqual([{
          ...itemMembro, propriedades: [{ ...vinculoB1, cargo: Cargo.GERENTE }, vinculoB2],
        }]));
      await conferirVinculos(b, [{ ...vinculoB1, cargo: Cargo.GERENTE }, vinculoB2]);
      await listarEquipe(b.propriedade).expect(200);
      await listarEquipe(b2.propriedade).expect(403);
      await api.patch(cargoLocal).set('Authorization', b.token)
        .send({ idPropriedade: a.propriedade, cargo: Cargo.GERENTE }).expect(404);
      await api.patch(cargoLocal).set('Authorization', b.token)
        .send({ idPropriedade: b.propriedade, cargo: Cargo.FUNCIONARIO }).expect(200);
      await listarEquipe(b.propriedade).expect(403);
      await api.get('/propriedades/' + b.propriedade).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(200);

      await api.delete(vinculoLocal + b.propriedade).set('Authorization', b.token).expect(200);
      await conferirVinculos(b, [vinculoB2]);
      await conferirVinculos(a, [vinculoA]);
      await api.get(sync).query({ propriedadeId: b.propriedade }).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(404);
      await api.get('/propriedades/' + b2.propriedade).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(200);

      await api.delete('/organizacoes/membros/' + membro).set('Authorization', b.token).expect(204);
      await listarMembros(b).query({ cursor: membro }).expect(400);
      await listarMembros(a).query({ ...filtroB, idPropriedade: a.propriedade }).expect(200)
        .expect(({ body }) => expect(body.data).toContainEqual({
          idUsuario: membro, cargo: 'MEMBRO', propriedades: [vinculoA],
        }));
      await historico(b).expect(200).expect(({ body }) => {
        const eventos = body.filter(evento => evento.idUsuario === membro);
        expect(eventos.filter(evento => evento.tipo === 'CARGO_PROPRIEDADE_ALTERADO')).toEqual([
          expect.objectContaining({ idAtor: administradorB, idPropriedade: b.propriedade, cargoAnterior: 'GERENTE', cargoNovo: 'FUNCIONARIO' }),
          expect.objectContaining({ idAtor: administradorB, idPropriedade: b.propriedade, cargoAnterior: 'FUNCIONARIO', cargoNovo: 'GERENTE' }),
        ]);
        expect(eventos).toEqual(expect.arrayContaining([
          expect.objectContaining({ tipo: 'VINCULO_ORGANIZACAO_CRIADO', idAtor: membro, cargoNovo: 'MEMBRO' }),
          expect.objectContaining({ tipo: 'VINCULO_PROPRIEDADE_CRIADO', idPropriedade: b2.propriedade, cargoNovo: 'VETERINARIO' }),
          expect.objectContaining({ tipo: 'VINCULO_PROPRIEDADE_REVOGADO', idPropriedade: b.propriedade }),
          expect.objectContaining({ tipo: 'VINCULO_PROPRIEDADE_REVOGADO', idPropriedade: b2.propriedade }),
          expect.objectContaining({ tipo: 'VINCULO_ORGANIZACAO_REVOGADO', idAtor: administradorB, cargoAnterior: 'MEMBRO' }),
        ]));
      });
      await api.get(sync).query({ propriedadeId: b.propriedade }).set('Authorization', tokenMembro)
        .set('X-Organizacao-Id', b.organizacao).expect(403);
      await aceitar(convite.idConvite, tokenMembro).expect(409);
      const { rows: restantes } = await pool.query(
        'SELECT id_propriedade FROM usuariopropriedade WHERE id_usuario = $1', [membro],
      );
      expect(restantes).toEqual([{ id_propriedade: a.propriedade }]);
      await api.delete('/alertas/' + alertaLocalA).set('Authorization', a.token).expect(204);
      await api.get(sync).query({ propriedadeId: a.propriedade, updated_at: '2000-01-01T00:00:00.000Z' })
        .set('Authorization', tokenMembro).expect(200)
        .expect(({ body }) => expect(body).toEqual([
          expect.objectContaining({ idAlerta: alertaLocalA, deletedAt: expect.any(String) }),
        ]));
    } finally {
      await app.close();
    }
  }, 20000);

  it('isola o histórico de convites e serializa cancelamento e aceite nos dois sentidos', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const tokenA = 'Bearer ' + sign({ sub: 'auth-dono-a' }, segredo);
      const tokenB = 'Bearer ' + sign({ sub: 'auth-dono-b' }, segredo);
      const gerenteToken = 'Bearer ' + sign({ sub: 'auth-gerente' }, segredo);
      const caminho = '/organizacoes/convites';
      const emitir = async (cargo: Cargo) => {
        const { body } = await api.post(caminho).set('Authorization', tokenA).set('X-Organizacao-Id', orgA)
          .send({ idUsuario: donoB, propriedades: [{ idPropriedade: fazendaA, cargo }] }).expect(201);
        return body.idConvite as string;
      };
      const cancelar = (id: string, token = tokenA, org = orgA) =>
        api.delete(`${caminho}/${id}`).set('Authorization', token).set('X-Organizacao-Id', org);
      const aceitar = (id: string) => api.post(`${caminho}/${id}/aceitar`).set('Authorization', tokenB);
      const listarEmitidos = (token = tokenA, org = orgA) =>
        api.get(caminho + '/emitidos').set('Authorization', token).set('X-Organizacao-Id', org);
      const listarRecebidos = () => api.get(caminho).set('Authorization', tokenB);

      const aguardarBloqueio = async (funcao: string) => {
        for (let tentativa = 0; tentativa < 100; tentativa++) {
          const { rows: [atividade] } = await pool.query(`
            SELECT count(*)::int AS total FROM pg_stat_activity
            WHERE usename = $1 AND wait_event_type = 'Lock' AND query LIKE $2
          `, [loginApi, '%' + funcao + '%']);
          if (atividade.total === 1) return true;
          await esperar(20);
        }
        return false;
      };
      const disputar = async (id: string, aceitarPrimeiro: boolean) => {
        const cliente = await pool.connect();
        const requisicoes: Array<Promise<request.Response>> = [];
        let emEspera: boolean[] = [];
        try {
          await cliente.query('BEGIN');
          await cliente.query('SELECT 1 FROM conviteorganizacao WHERE id_convite = $1 FOR UPDATE', [id]);
          requisicoes.push(Promise.resolve(aceitarPrimeiro ? aceitar(id) : cancelar(id)));
          const primeira = await aguardarBloqueio(aceitarPrimeiro ? 'buffs_aceitar_convite' : 'buffs_cancelar_convite');
          requisicoes.push(Promise.resolve(aceitarPrimeiro ? cancelar(id) : aceitar(id)));
          const segunda = await aguardarBloqueio(aceitarPrimeiro ? 'buffs_cancelar_convite' : 'buffs_aceitar_convite');
          emEspera = [primeira, segunda];
        } finally {
          try {
            await cliente.query('ROLLBACK');
          } finally {
            cliente.release();
          }
        }
        const respostas = await Promise.all(requisicoes);
        expect(emEspera).toEqual([true, true]);
        return respostas.map(resposta => resposta.status);
      };

      const vencido = await emitir(Cargo.FUNCIONARIO);
      await pool.query("UPDATE conviteorganizacao SET expira_em = now() - interval '1 second' WHERE id_convite = $1", [vencido]);
      await listarEmitidos().expect(200).expect(({ body }) =>
        expect(body).toContainEqual(expect.objectContaining({ idConvite: vencido, estado: 'EXPIRADO' })));
      await cancelar(vencido).expect(410);
      const primeiro = await emitir(Cargo.FUNCIONARIO);

      await listarEmitidos(tokenB, orgB).expect(200).expect([]);
      await listarEmitidos(tokenA, orgB).expect(403);
      await listarEmitidos(gerenteToken).expect(403);
      await cancelar(primeiro, tokenB, orgB).expect(404);
      await cancelar(primeiro, gerenteToken).expect(403);
      await listarEmitidos().expect(200).expect(({ body }) => expect(body).toEqual([
        expect.objectContaining({
          idConvite: primeiro, idUsuario: donoB, estado: 'PENDENTE',
          propriedades: [expect.objectContaining({ idPropriedade: fazendaA, cargo: Cargo.FUNCIONARIO })],
        }),
      ]));
      expect(await disputar(primeiro, false)).toEqual([204, 409]);
      await listarRecebidos().expect(200).expect([]);
      await api.get('/propriedades/' + fazendaA).set('Authorization', tokenB).set('X-Organizacao-Id', orgA).expect(403);

      const segundo = await emitir(Cargo.VETERINARIO);
      expect(segundo).not.toBe(primeiro);
      await aceitar(primeiro).expect(409);
      await listarRecebidos().expect(200).expect(({ body }) => expect(body).toEqual([
        expect.objectContaining({ idConvite: segundo }),
      ]));
      expect(await disputar(segundo, true)).toEqual([200, 409]);
      await api.get('/organizacoes/auditoria').set('Authorization', tokenA).set('X-Organizacao-Id', orgA).query({ limit: 100 })
        .expect(200).expect(({ body }) => {
          expect(body.filter(evento => evento.idConvite === primeiro).map(evento => evento.tipo))
            .toEqual(['CONVITE_CANCELADO', 'CONVITE_EMITIDO']);
          expect(body.filter(evento => evento.idConvite === segundo).map(evento => evento.tipo))
            .toEqual(['CONVITE_ACEITO', 'CONVITE_EMITIDO']);
          expect(body).toContainEqual(expect.objectContaining({
            idConvite: primeiro, tipo: 'CONVITE_CANCELADO', idAtor: donoA, idUsuario: donoB,
          }));
        });
      await listarEmitidos().expect(200).expect(({ body }) => expect(body).toEqual([
        expect.objectContaining({ idConvite: segundo, estado: 'ACEITO', canceladoEm: null }),
        expect.objectContaining({ idConvite: primeiro, estado: 'CANCELADO', canceladoPor: donoA, aceitoEm: null }),
      ]));
      expect((await pool.query(
        'SELECT id_propriedade, cargo FROM usuariopropriedade WHERE id_organizacao = $1 AND id_usuario = $2', [orgA, donoB],
      )).rows).toEqual([{ id_propriedade: fazendaA, cargo: Cargo.VETERINARIO }]);
      await api.get('/propriedades/' + fazendaB).set('Authorization', tokenB).set('X-Organizacao-Id', orgB).expect(200);
      await api.delete('/organizacoes/membros/' + donoB).set('Authorization', tokenA).set('X-Organizacao-Id', orgA).expect(204);
    } finally {
      await app.close();
    }
  }, 20000);

  it('pagina convites emitidos por estado, conta e período com o mesmo formato de cada item legado', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const listar = (sub = 'auth-dono-a', organizacao = orgA) =>
        api.get('/organizacoes/convites/emitidos').set('Authorization', 'Bearer ' + sign({ sub }, segredo))
          .set('X-Organizacao-Id', organizacao);
      const id = (numero: number) => '34000000-0000-4000-8000-' + String(numero).padStart(12, '0');
      const instante = '2025-04-02T23:59:59.999998Z';
      const gravar = (numero: number, opcoes: {
        estado?: string; data?: string; conta?: string; outraOrganizacao?: boolean; semPropriedade?: boolean;
      } = {}) => pool.query(`
        WITH emitido AS (
          INSERT INTO conviteorganizacao
            (id_convite,id_organizacao,id_usuario,criado_por,criado_em,expira_em,aceito_em,cancelado_em,cancelado_por)
          VALUES ($1,$2,$3,$4,$5,now() + CASE WHEN $6 = 'EXPIRADO' THEN interval '-1 day' ELSE interval '1 day' END,
            CASE WHEN $6 = 'ACEITO' THEN $5::timestamptz END,
            CASE WHEN $6 = 'CANCELADO' THEN $5::timestamptz END,
            CASE WHEN $6 = 'CANCELADO' THEN $4::uuid END)
          RETURNING id_convite, id_organizacao
        )
        INSERT INTO convitepropriedade (id_convite,id_organizacao,id_propriedade,cargo)
          SELECT id_convite,id_organizacao,$7,'FUNCIONARIO' FROM emitido WHERE NOT $8::boolean
      `, [
        id(numero), opcoes.outraOrganizacao ? orgB : orgA, opcoes.conta ?? donoB,
        opcoes.outraOrganizacao ? donoB : donoA, opcoes.data ?? instante, opcoes.estado ?? 'CANCELADO',
        opcoes.outraOrganizacao ? fazendaB : fazendaA, opcoes.semPropriedade ?? false,
      ]);
      await Promise.all([
        gravar(1), gravar(2), gravar(3, { data: '2025-04-02T23:59:59.999997Z' }),
        gravar(4, { data: '2025-04-03T00:00:00Z' }), gravar(5, { conta: gerente }),
        gravar(6, { estado: 'PENDENTE' }), gravar(7, { estado: 'EXPIRADO', conta: funcionario }),
        gravar(8, { estado: 'ACEITO' }), gravar(9, { outraOrganizacao: true }),
        gravar(11, { semPropriedade: true, data: '2025-04-02T23:59:59.999999Z' }),
      ]);

      const { body: legado } = await listar().expect(200);
      expect(Array.isArray(legado)).toBe(true);
      await listar().query({ cursor: 'inicio', limit: 100 }).expect(200)
        .expect(({ body }) => expect(body).toEqual({ data: legado, proximoCursor: null }));
      const ids = (linhas: Array<{ idConvite: string }>) => linhas.map(linha => linha.idConvite);
      for (const [estado, numero, conta] of [
        ['ACEITO', 8, donoB], ['PENDENTE', 6, donoB], ['EXPIRADO', 7, funcionario],
      ] as const) {
        await listar().query({ estado, idUsuario: conta, de: '2025-04-02', ate: '2025-04-02' })
          .expect(200).expect(({ body }) => expect(ids(body.data)).toEqual([id(numero)]));
      }

      const filtros = { estado: 'CANCELADO', idUsuario: donoB, de: '2025-04-02', ate: '2025-04-02', limit: 1 };
      const { body: primeira } = await listar().query(filtros).expect(200);
      expect(ids(primeira.data)).toEqual([id(1)]);
      expect(primeira.proximoCursor).toBe(id(1));

      await gravar(10, { data: '2025-04-02T23:59:59.999999Z' });
      await listar().query(filtros).expect(200)
        .expect(({ body }) => expect(ids(body.data)).toEqual([id(10)]));
      const { body: segunda } = await listar().query({ ...filtros, cursor: primeira.proximoCursor }).expect(200);
      expect(ids(segunda.data)).toEqual([id(2)]);
      expect(segunda.proximoCursor).toBe(id(2));
      await listar().query({ ...filtros, cursor: segunda.proximoCursor }).expect(200)
        .expect(({ body }) => expect(body).toEqual({
          data: [legado.find(convite => convite.idConvite === id(3))], proximoCursor: null,
        }));

      await listar('auth-dono-b', orgB).query(filtros).expect(200)
        .expect(({ body }) => expect(ids(body.data)).toEqual([id(9)]));
      await listar('auth-gerente').query(filtros).expect(403);
      await listar('auth-dono-a', orgB).query(filtros).expect(403);
      const db = app.get(DatabaseService);
      const paginarSemGuard = () => db.db.execute(sql`SELECT * FROM buffs_paginar_convites_emitidos(
        NULL::text, NULL::uuid, NULL::timestamptz, NULL::timestamptz, NULL::uuid, 2
      )`);
      for (const contexto of [
        { idUsuario: gerente, idOrganizacao: orgA },
        { idUsuario: donoA, idOrganizacao: null },
      ]) {
        await expect(db.executarComoUsuario(contexto, paginarSemGuard))
          .rejects.toMatchObject({ cause: { code: '42501' } });
      }
      for (const numero of [4, 5, 8, 9, 11, 99]) {
        await listar().query({ ...filtros, cursor: id(numero) }).expect(400);
      }
      await listar().query({ estado: 'INEXISTENTE' }).expect(400);
      await listar().query({ cursor: 'invalido' }).expect(400);
      await listar().query({ limit: 101 }).expect(400);
      await listar().query({ de: '2025-04-03', ate: '2025-04-02' }).expect(400);
    } finally {
      await app.close();
    }
  }, 20000);

  it('combina filtros da auditoria e mantém o cursor isolado e estável entre novas gravações', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const api = request(app.getHttpServer());
      const rota = '/organizacoes/auditoria';
      const token = (sub: string) => 'Bearer ' + sign({ sub }, segredo);
      const listar = (sub = 'auth-dono-a', org = orgA) =>
        api.get(rota).set('Authorization', token(sub)).set('X-Organizacao-Id', org);
      const tipo = 'CARGO_PROPRIEDADE_ALTERADO';
      const filtros = { de: '2025-03-10', ate: '2025-03-10', tipo, idUsuario: gerente, idPropriedade: fazendaA };
      const id = (numero: number) => '33000000-0000-4000-8000-' + String(numero).padStart(12, '0');
      const gravar = (numero: number, campos: {
        instante?: string; organizacao?: string; usuario?: string; propriedade?: string | null;
        tipo?: string; propriedadesConvidadas?: string[];
      } = {}) => pool.query(`
        INSERT INTO auditoriaorganizacao
          (id_evento,id_organizacao,tipo,id_usuario,id_propriedade,ocorrido_em,propriedades)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
      `, [
        id(numero), campos.organizacao ?? orgA, campos.tipo ?? tipo, campos.usuario ?? gerente,
        campos.propriedade === undefined ? fazendaA : campos.propriedade,
        campos.instante ?? '2025-03-10T23:59:59.999998Z',
        campos.propriedadesConvidadas ? JSON.stringify(campos.propriedadesConvidadas.map(idPropriedade => ({
          idPropriedade, cargo: Cargo.GERENTE,
        }))) : null,
      ]);
      await Promise.all([
        gravar(4), gravar(3), gravar(2, { instante: '2025-03-10T23:59:59.999997Z' }),
        gravar(10, { tipo: 'VINCULO_PROPRIEDADE_CRIADO' }), gravar(11, { usuario: funcionario }),
        gravar(12, { propriedade: fazendaRollback }), gravar(13, { instante: '2025-03-11T00:00:00Z' }),
        gravar(14, { organizacao: orgB, propriedade: fazendaB }),
        gravar(15, { tipo: 'CONVITE_EMITIDO', propriedade: null, propriedadesConvidadas: [fazendaA, fazendaRollback] }),
      ]);

      const db = app.get(DatabaseService);
      for (const consulta of [
        sql`SELECT DISTINCT id_organizacao FROM auditoriaorganizacao`,
        sql`SELECT DISTINCT id_organizacao FROM auditoriapropriedade`,
      ]) {
        const escopos = () => db.db.execute(consulta);
        expect((await db.executarComoUsuario({ idUsuario: donoA, idOrganizacao: orgA }, escopos)).rows)
          .toEqual([{ id_organizacao: orgA }]);
        expect((await db.executarComoUsuario({ idUsuario: donoA, idOrganizacao: orgB }, escopos)).rows).toEqual([]);
        expect((await db.executarComoUsuario({ idUsuario: donoA, idOrganizacao: null }, escopos)).rows).toEqual([]);
      }

      const ids = (eventos: Array<{ idEvento: string }>) => eventos.map(evento => evento.idEvento);
      await listar().query({ ...filtros, page: 2, limit: 2 }).expect(200)
        .expect(({ body }) => expect(ids(body)).toEqual([id(2)]));
      await listar().query({ ...filtros, tipo: 'CONVITE_EMITIDO', idPropriedade: fazendaA.toUpperCase() }).expect(200)
        .expect(({ body }) => expect(ids(body)).toEqual([id(15)]));
      await listar('auth-dono-b', orgB).query({ ...filtros, idPropriedade: fazendaB }).expect(200)
        .expect(({ body }) => expect(ids(body)).toEqual([id(14)]));
      await listar('auth-gerente').query(filtros).expect(403);
      await listar('auth-dono-a', orgB).query(filtros).expect(403);
      await listar().query({ cursor: id(14) }).expect(400);
      await listar().query({ ...filtros, cursor: id(14) }).expect(400);
      await listar().query({ ...filtros, cursor: id(12) }).expect(400);
      await listar().query({ cursor: 'inicio', page: 1 }).expect(400);
      await listar().query({ cursor: 'invalido' }).expect(400);
      await listar().query({ de: '2025-03-11', ate: '2025-03-10' }).expect(400);
      await listar().query({ tipo: 'INEXISTENTE' }).expect(400);

      const { body: primeira } = await listar().query({ ...filtros, cursor: 'inicio', limit: 1 }).expect(200);
      expect(ids(primeira.data)).toEqual([id(4)]);
      expect(primeira.proximoCursor).toBe(id(4));
      await gravar(5, { instante: '2025-03-10T23:59:59.999999Z' });
      await listar().query({ ...filtros, cursor: 'inicio', limit: 1 }).expect(200)
        .expect(({ body }) => expect(ids(body.data)).toEqual([id(5)]));
      const { body: segunda } = await listar().query({ ...filtros, cursor: primeira.proximoCursor, limit: 1 }).expect(200);
      expect(ids(segunda.data)).toEqual([id(3)]);
      expect(segunda.proximoCursor).toBe(id(3));
      await listar().query({ ...filtros, cursor: segunda.proximoCursor, limit: 1 }).expect(200)
        .expect(({ body }) => {
          expect(ids(body.data)).toEqual([id(2)]);
          expect(body.proximoCursor).toBeNull();
        });
    } finally {
      await app.close();
    }
  }, 20000);

  it('altera cargos de organização com auditoria e protege o último admin em rebaixamentos concorrentes', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    const bancoApi = new Pool({ connectionString: urlApi.href });
    try {
      await app.init();
      const [org, outraOrg, titular, membro, candidato, externo, fazenda] = Array.from({ length: 7 }, () => randomUUID());
      await pool.query(`
        INSERT INTO usuario (id_usuario, auth_id, cargo)
        VALUES ($1,'gestao-titular','PROPRIETARIO'),($2,'gestao-membro','VETERINARIO'),
          ($3,'gestao-candidato','FUNCIONARIO'),($4,'gestao-externo','FUNCIONARIO')
      `, [titular, membro, candidato, externo]);
      await pool.query("INSERT INTO organizacao (id_organizacao,nome) VALUES ($1,'Gestão A'),($2,'Gestão B')", [org, outraOrg]);
      await pool.query(`
        INSERT INTO usuarioorganizacao (id_organizacao,id_usuario,cargo)
        VALUES ($1,$3,'ADMIN'),($1,$4,'MEMBRO'),($1,$5,'MEMBRO'),($2,$4,'ADMIN'),($2,$6,'MEMBRO')
      `, [org, outraOrg, titular, membro, candidato, externo]);
      await pool.query('INSERT INTO propriedade (id_propriedade,id_organizacao,id_dono) VALUES ($1,$2,$3)', [fazenda, org, titular]);
      await pool.query(`
        INSERT INTO usuariopropriedade (id_propriedade,id_organizacao,id_usuario,cargo) VALUES ($1,$2,$3,'VETERINARIO')
      `, [fazenda, org, membro]);

      const api = request(app.getHttpServer());
      const tokens = new Map<string, string>([
        [titular, 'Bearer ' + sign({ sub: 'gestao-titular' }, segredo)],
        [membro, 'Bearer ' + sign({ sub: 'gestao-membro' }, segredo)],
      ]);
      const alterar = (ator: string, alvo: string, cargo: string, organizacao = org) =>
        api.patch(`/organizacoes/membros/${alvo}/cargo`).set('Authorization', tokens.get(ator)!)
          .set('X-Organizacao-Id', organizacao).send({ cargo });
      const historico = (ator: string, organizacao = org) =>
        api.get('/organizacoes/auditoria').set('Authorization', tokens.get(ator)!)
          .set('X-Organizacao-Id', organizacao).query({ tipo: 'CARGO_ORGANIZACAO_ALTERADO' });
      const aguardarBloqueios = async (quantidade: number) => {
        for (let tentativa = 0; tentativa < 100; tentativa++) {
          const { rows: [atividade] } = await pool.query(`
            SELECT count(*)::int AS total FROM pg_stat_activity
            WHERE usename = $1 AND wait_event_type = 'Lock' AND query LIKE '%buffs_alterar_cargo_organizacao%'
          `, [loginApi]);
          if (atividade.total === quantidade) return true;
          await esperar(20);
        }
        return false;
      };
      const cargoNaOrganizacao = (id: string) => pool.query(
        'SELECT cargo FROM usuarioorganizacao WHERE id_organizacao = $1 AND id_usuario = $2', [org, id],
      );

      await alterar(membro, membro, 'ADMIN').expect(403);
      await alterar(titular, externo, 'ADMIN').expect(404);
      await alterar(titular, membro, 'ADMIN', outraOrg).expect(403);
      await alterar(titular, membro, 'GERENTE').expect(400);
      await alterar(titular, titular, 'MEMBRO').expect(409);
      await historico(membro).expect(403);
      await historico(membro, outraOrg).expect(200).expect([]);
      const db = app.get(DatabaseService);
      await expect(db.executarComoUsuario({ idUsuario: titular, idOrganizacao: org }, () => db.db.execute(sql`
        UPDATE usuarioorganizacao SET cargo = 'ADMIN' WHERE id_organizacao = ${org} AND id_usuario = ${membro}
      `))).rejects.toMatchObject({ cause: { code: '42501' } });
      await expect(db.executarComoUsuario({ idUsuario: titular, idOrganizacao: null }, () => db.db.execute(sql`
        SELECT buffs_alterar_cargo_organizacao(${membro}::uuid, 'ADMIN')
      `))).rejects.toMatchObject({ cause: { code: '42501' } });
      await alterar(titular, membro, 'ADMIN').expect(204);
      await alterar(titular, membro, 'ADMIN').expect(204);
      await historico(membro).expect(200).expect(({ body }) => expect(body).toEqual([
        expect.objectContaining({ idOrganizacao: org, idAtor: titular, idUsuario: membro, cargoAnterior: 'MEMBRO', cargoNovo: 'ADMIN' }),
      ]));

      const bloqueio = await pool.connect();
      let disputas: Promise<request.Response[]> | undefined;
      let ambasAguardaram = false;
      try {
        await bloqueio.query('BEGIN');
        await bloqueio.query('SELECT FROM organizacao WHERE id_organizacao = $1 FOR NO KEY UPDATE', [org]);
        disputas = Promise.all([alterar(titular, titular, 'MEMBRO'), alterar(membro, membro, 'MEMBRO')]);
        ambasAguardaram = await aguardarBloqueios(2);
      } finally {
        try { await bloqueio.query('ROLLBACK'); } finally { bloqueio.release(); }
      }
      const respostas = await disputas!;
      expect(ambasAguardaram).toBe(true);
      expect(respostas.map(resposta => resposta.status).sort()).toEqual([204, 409]);
      const [rebaixado, administrador] = respostas[0].status === 204 ? [titular, membro] : [membro, titular];
      expect((await cargoNaOrganizacao(administrador)).rows).toEqual([{ cargo: 'ADMIN' }]);
      expect((await cargoNaOrganizacao(rebaixado)).rows).toEqual([{ cargo: 'MEMBRO' }]);
      await historico(rebaixado).expect(403);
      await historico(administrador).expect(200).expect(({ body }) => expect(body.filter(evento => evento.cargoNovo === 'MEMBRO')).toEqual([
        expect.objectContaining({ idAtor: rebaixado, idUsuario: rebaixado, cargoAnterior: 'ADMIN', cargoNovo: 'MEMBRO' }),
      ]));

      await alterar(administrador, rebaixado, 'ADMIN').expect(204);
      const antiga = await bancoApi.connect();
      try {
        await antiga.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        await antiga.query("SELECT set_config('buffs.usuario_id',$1,true), set_config('buffs.organizacao_id',$2,true)", [administrador, org]);
        await alterar(rebaixado, rebaixado, 'MEMBRO').expect(204);
        await expect(antiga.query('SELECT buffs_alterar_cargo_organizacao($1,$2)', [administrador, 'MEMBRO']))
          .rejects.toMatchObject({ code: '40001' });
      } finally {
        try { await antiga.query('ROLLBACK'); } finally { antiga.release(); }
      }
      expect((await cargoNaOrganizacao(administrador)).rows).toEqual([{ cargo: 'ADMIN' }]);

      // A próxima operação do admin rebaixado começa antes do commit e precisa revalidar o cargo após o lock.
      await alterar(administrador, rebaixado, 'ADMIN').expect(204);
      const escritor = await bancoApi.connect();
      let tentativa: Promise<request.Response> | undefined;
      let aguardou = false;
      try {
        await escritor.query('BEGIN');
        await escritor.query("SELECT set_config('buffs.usuario_id',$1,true), set_config('buffs.organizacao_id',$2,true)", [administrador, org]);
        await escritor.query('SELECT buffs_alterar_cargo_organizacao($1,$2)', [rebaixado, 'MEMBRO']);
        tentativa = Promise.resolve(alterar(rebaixado, candidato, 'ADMIN'));
        aguardou = await aguardarBloqueios(1);
        await escritor.query('COMMIT');
      } finally {
        try { await escritor.query('ROLLBACK'); } finally { escritor.release(); }
      }
      expect((await tentativa!).status).toBe(403);
      expect(aguardou).toBe(true);

      const reversao = new Error('Reverter promoção');
      await expect(db.executarComoUsuario({ idUsuario: administrador, idOrganizacao: org }, () => db.db.transaction(async tx => {
        await tx.execute(sql`SELECT buffs_alterar_cargo_organizacao(${candidato}::uuid, 'ADMIN')`);
        expect((await tx.execute(sql`
          SELECT id_ator, cargo_anterior, cargo_novo FROM auditoriaorganizacao
          WHERE id_usuario = ${candidato} AND tipo = 'CARGO_ORGANIZACAO_ALTERADO'
        `)).rows).toEqual([{ id_ator: administrador, cargo_anterior: 'MEMBRO', cargo_novo: 'ADMIN' }]);
        throw reversao;
      }))).rejects.toBe(reversao);
      expect((await cargoNaOrganizacao(candidato)).rows).toEqual([{ cargo: 'MEMBRO' }]);
      await historico(administrador).expect(200).expect(({ body }) =>
        expect(body.some(evento => evento.idUsuario === candidato)).toBe(false));
      await historico(membro, outraOrg).expect(200).expect([]);
      expect((await pool.query('SELECT cargo FROM usuariopropriedade WHERE id_usuario = $1 AND id_propriedade = $2',
        [membro, fazenda])).rows).toEqual([{ cargo: 'VETERINARIO' }]);
    } finally {
      await bancoApi.end();
      await app.close();
    }
  }, 20000);

  it('permite a saída voluntária com auditoria e isola as disputas com revogação e rebaixamento', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const [org, outraOrg, primeiro, segundo, membro, titular, concorrente, fazenda, outraFazenda] =
        Array.from({ length: 9 }, () => randomUUID());
      const contas = [primeiro, segundo, membro, titular, concorrente];
      await pool.query(`
        INSERT INTO usuario (id_usuario, auth_id, cargo)
        SELECT id, 'saida-' || id, 'FUNCIONARIO' FROM unnest($1::uuid[]) AS conta(id)
      `, [contas]);
      await pool.query("INSERT INTO organizacao (id_organizacao,nome) VALUES ($1,'Saída A'),($2,'Saída B')", [org, outraOrg]);
      await pool.query(`
        INSERT INTO usuarioorganizacao (id_organizacao,id_usuario,cargo)
        VALUES ($1,$3,'ADMIN'),($1,$4,'ADMIN'),($1,$5,'MEMBRO'),($1,$6,'MEMBRO'),($1,$7,'MEMBRO'),
          ($2,$5,'ADMIN')
      `, [org, outraOrg, ...contas]);
      await pool.query(`
        INSERT INTO propriedade (id_propriedade,id_organizacao,id_dono) VALUES ($1,$2,$3),($4,$5,$6)
      `, [fazenda, org, titular, outraFazenda, outraOrg, membro]);
      await pool.query(`
        INSERT INTO usuariopropriedade (id_propriedade,id_organizacao,id_usuario,cargo)
        VALUES ($1,$2,$3,'VETERINARIO'),($1,$2,$4,'FUNCIONARIO')
      `, [fazenda, org, membro, concorrente]);

      const api = request(app.getHttpServer());
      const tokens = new Map<string, string>(contas.map(id => [id, 'Bearer ' + sign({ sub: 'saida-' + id }, segredo)]));
      const sair = (id: string) => api.delete('/organizacoes/membros/me').set('Authorization', tokens.get(id)!)
        .set('X-Organizacao-Id', org);
      const historico = (id: string, organizacao = org) =>
        api.get('/organizacoes/auditoria').set('Authorization', tokens.get(id)!).set('X-Organizacao-Id', organizacao);
      const consultarFazenda = (id: string, propriedade: string, organizacao: string) =>
        api.get('/propriedades/' + propriedade).set('Authorization', tokens.get(id)!).set('X-Organizacao-Id', organizacao);
      const consultarVinculos = (id: string) => pool.query(
        `SELECT v.id_organizacao, v.cargo, p.cargo AS cargo_local FROM usuarioorganizacao v
         LEFT JOIN usuariopropriedade p USING (id_organizacao,id_usuario) WHERE v.id_usuario = $1`, [id],
      );
      const disputar = async (operacoes: () => request.Test[], funcoes: string[]) => {
        const bloqueio = await pool.connect();
        let requisicoes: Promise<request.Response[]> | undefined;
        let aguardaram = false;
        try {
          await bloqueio.query('BEGIN');
          await bloqueio.query('SELECT FROM organizacao WHERE id_organizacao = $1 FOR NO KEY UPDATE', [org]);
          requisicoes = Promise.all(operacoes());
          for (let tentativa = 0; tentativa < 100; tentativa++) {
            const { rows: [atividade] } = await pool.query(`
              SELECT count(*)::int AS total FROM pg_stat_activity
              WHERE usename = $1 AND wait_event_type = 'Lock' AND query LIKE ANY ($2::text[])
            `, [loginApi, funcoes.map(nome => '%' + nome + '%')]);
            if (atividade.total === 2) {
              aguardaram = true;
              break;
            }
            await esperar(20);
          }
        } finally {
          try { await bloqueio.query('ROLLBACK'); } finally { bloqueio.release(); }
        }
        const respostas = await requisicoes!;
        expect(aguardaram).toBe(true);
        return respostas.map(resposta => resposta.status);
      };

      await api.delete('/organizacoes/membros/me').set('Authorization', tokens.get(membro)!).expect(400);
      await consultarFazenda(membro, fazenda, org).expect(200);
      await sair(titular).expect(409).expect(({ body }) => expect(body.message).toMatch(/titular/));
      const db = app.get(DatabaseService);
      await expect(db.executarComoUsuario({ idUsuario: membro, idOrganizacao: null }, () =>
        db.db.execute(sql`SELECT buffs_sair_organizacao()`))).rejects.toMatchObject({ cause: { code: '42501' } });
      const reversao = new Error('Reverter saída');
      await expect(db.executarComoUsuario({ idUsuario: membro, idOrganizacao: org }, () => db.db.transaction(async tx => {
        await tx.execute(sql`SELECT buffs_sair_organizacao()`);
        throw reversao;
      }))).rejects.toBe(reversao);
      await consultarFazenda(membro, fazenda, org).expect(200);
      await historico(primeiro).expect(200).expect(({ body }) =>
        expect(body.some(evento => evento.idUsuario === membro && evento.tipo.endsWith('_REVOGADO'))).toBe(false));

      await sair(membro).expect(204);
      await sair(membro).expect(403);
      await consultarFazenda(membro, fazenda, org).expect(403);
      await consultarFazenda(membro, outraFazenda, outraOrg).expect(200);
      await api.get('/organizacoes').set('Authorization', tokens.get(membro)!).expect(200)
        .expect(({ body }) => expect(body.map(item => item.idOrganizacao)).toEqual([outraOrg]));
      expect((await consultarVinculos(membro)).rows).toEqual([{ id_organizacao: outraOrg, cargo: 'ADMIN', cargo_local: null }]);
      await historico(primeiro).expect(200).expect(({ body }) => expect(
        body.filter(evento => evento.idUsuario === membro && evento.tipo.endsWith('_REVOGADO')),
      ).toEqual(expect.arrayContaining([
        expect.objectContaining({ tipo: 'VINCULO_ORGANIZACAO_REVOGADO', idOrganizacao: org, idAtor: membro, cargoAnterior: 'MEMBRO' }),
        expect.objectContaining({ tipo: 'VINCULO_PROPRIEDADE_REVOGADO', idPropriedade: fazenda, idAtor: membro, cargoAnterior: 'VETERINARIO' }),
      ])));
      await historico(membro, outraOrg).expect(200).expect(({ body }) =>
        expect(body.some(evento => evento.idOrganizacao !== outraOrg || evento.tipo.endsWith('_REVOGADO'))).toBe(false));

      await pool.query('UPDATE propriedade SET deleted_at = now() WHERE id_propriedade = $1', [fazenda]);
      await sair(titular).expect(409).expect(({ body }) => expect(body.message).toMatch(/titular/));
      const revogacoes = await disputar(() => [
        sair(concorrente),
        api.delete('/organizacoes/membros/' + concorrente).set('Authorization', tokens.get(primeiro)!).set('X-Organizacao-Id', org),
      ], ['buffs_sair_organizacao', 'buffs_remover_membro_organizacao']);
      expect([...revogacoes].sort()).toEqual([204, 404]);
      expect((await consultarVinculos(concorrente)).rows).toEqual([]);
      await historico(primeiro).expect(200).expect(({ body }) => expect(
        body.filter(evento => evento.idUsuario === concorrente && evento.tipo === 'VINCULO_ORGANIZACAO_REVOGADO'),
      ).toEqual([expect.objectContaining({ idAtor: revogacoes[0] === 204 ? concorrente : primeiro })]));

      const administracao = await disputar(() => [
        sair(primeiro),
        api.patch(`/organizacoes/membros/${segundo}/cargo`).set('Authorization', tokens.get(segundo)!)
          .set('X-Organizacao-Id', org).send({ cargo: 'MEMBRO' }),
      ], ['buffs_sair_organizacao', 'buffs_alterar_cargo_organizacao']);
      expect([...administracao].sort()).toEqual([204, 409]);
      const ultimo = administracao[0] === 204 ? segundo : primeiro;
      expect((await pool.query("SELECT id_usuario FROM usuarioorganizacao WHERE id_organizacao = $1 AND cargo = 'ADMIN'", [org])).rows)
        .toEqual([{ id_usuario: ultimo }]);
      await sair(ultimo).expect(409).expect(({ body }) => expect(body.message).toMatch(/administrador/));
      await historico(ultimo).expect(200).expect(({ body }) => expect(
        body.filter(evento => evento.tipo === 'VINCULO_ORGANIZACAO_REVOGADO'
          && [primeiro, segundo, titular].includes(evento.idUsuario)),
      ).toEqual(administracao[0] === 204 ? [
        expect.objectContaining({ idAtor: primeiro, idUsuario: primeiro, cargoAnterior: 'ADMIN' }),
      ] : []));
    } finally {
      await app.close();
    }
  }, 20000);

  it('transfere e audita a titularidade na mesma organização, inclusive em disputa com uma saída', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    try {
      await app.init();
      const [org, outraOrg, titular, admin, novo, alternativo, externo, saindo, fazenda, corrida, arquivada, fazendaSaida, fora] =
        Array.from({ length: 13 }, () => randomUUID());
      const contas = [titular, admin, novo, alternativo, externo, saindo];
      await pool.query(`
        INSERT INTO usuario (id_usuario, auth_id, cargo)
        SELECT id, 'titularidade-' || id, 'FUNCIONARIO' FROM unnest($1::uuid[]) AS conta(id)
      `, [contas]);
      await pool.query("INSERT INTO organizacao (id_organizacao,nome) VALUES ($1,'Titularidade A'),($2,'Titularidade B')", [org, outraOrg]);
      await pool.query(`
        INSERT INTO usuarioorganizacao (id_organizacao,id_usuario,cargo)
        VALUES ($1,$3,'ADMIN'),($1,$4,'ADMIN'),($1,$5,'MEMBRO'),($1,$6,'MEMBRO'),($1,$8,'MEMBRO'),
          ($2,$3,'MEMBRO'),($2,$4,'ADMIN'),($2,$7,'MEMBRO'),($2,$8,'MEMBRO')
      `, [org, outraOrg, ...contas]);
      await pool.query(`
        INSERT INTO propriedade (id_propriedade,id_organizacao,id_dono,deleted_at)
        VALUES ($1,$6,$8,NULL),($2,$6,$8,NULL),($3,$6,$8,'2025-01-01T00:00:00Z'),($4,$6,$8,NULL),($5,$7,$9,NULL)
      `, [fazenda, corrida, arquivada, fazendaSaida, fora, org, outraOrg, titular, admin]);
      await pool.query(`
        INSERT INTO usuariopropriedade (id_propriedade,id_organizacao,id_usuario,cargo) VALUES ($1,$2,$3,'VETERINARIO')
      `, [fazenda, org, titular]);

      const api = request(app.getHttpServer());
      const tokens = new Map<string, string>(contas.map(id => [id, 'Bearer ' + sign({ sub: 'titularidade-' + id }, segredo)]));
      const transferir = (ator: string, propriedade: string, idNovoTitular: string) =>
        api.patch(`/propriedades/${propriedade}/titularidade`).set('Authorization', tokens.get(ator)!)
          .set('X-Organizacao-Id', org).send({ idNovoTitular });
      const consultar = (ator: string, propriedade: string) => api.get('/propriedades/' + propriedade)
        .set('Authorization', tokens.get(ator)!).set('X-Organizacao-Id', org);
      const editar = (ator: string, propriedade: string) => api.patch('/propriedades/' + propriedade)
        .set('Authorization', tokens.get(ator)!).set('X-Organizacao-Id', org).send({ nome: 'Nome atualizado' });
      const sair = (ator: string) => api.delete('/organizacoes/membros/me')
        .set('Authorization', tokens.get(ator)!).set('X-Organizacao-Id', org);
      const tipo = 'TITULARIDADE_PROPRIEDADE_TRANSFERIDA';
      const historico = (organizacao = org) => api.get('/organizacoes/auditoria')
        .set('Authorization', tokens.get(admin)!).set('X-Organizacao-Id', organizacao).query({ tipo });
      const dadosPropriedade = (id: string) => pool.query(
        'SELECT id_dono,id_organizacao,deleted_at FROM propriedade WHERE id_propriedade = $1', [id],
      );
      const disputar = async (operacoes: () => request.Test[]) => {
        const bloqueio = await pool.connect();
        let requisicoes: Promise<request.Response[]> | undefined;
        let aguardaram = false;
        try {
          await bloqueio.query('BEGIN');
          await bloqueio.query('SELECT FROM organizacao WHERE id_organizacao = $1 FOR NO KEY UPDATE', [org]);
          requisicoes = Promise.all(operacoes());
          for (let tentativa = 0; tentativa < 100; tentativa++) {
            const { rows: [atividade] } = await pool.query(`
              SELECT count(*)::int AS total FROM pg_stat_activity WHERE usename = $1 AND wait_event_type = 'Lock'
                AND query LIKE ANY (ARRAY['%buffs_transferir_titularidade%', '%buffs_sair_organizacao%'])
            `, [loginApi]);
            if (atividade.total === 2) {
              aguardaram = true;
              break;
            }
            await esperar(20);
          }
        } finally {
          try { await bloqueio.query('ROLLBACK'); } finally { bloqueio.release(); }
        }
        const respostas = await requisicoes!;
        expect(aguardaram).toBe(true);
        return respostas.map(resposta => resposta.status);
      };

      await consultar(novo, fazenda).expect(404);
      await transferir(admin, fazenda, novo).expect(403);
      await transferir(titular, fazenda, externo).expect(404);
      await transferir(titular, fora, novo).expect(404);
      await transferir(titular, fazenda, 'invalido').expect(400);
      await transferir(titular, fazenda, titular).expect(204);
      await historico().expect(200).expect([]);
      const db = app.get(DatabaseService);
      await expect(db.executarComoUsuario({ idUsuario: titular, idOrganizacao: org }, () => db.db.execute(sql`
        UPDATE propriedade SET id_dono = ${novo} WHERE id_propriedade = ${fazenda}
      `))).rejects.toMatchObject({ cause: { code: '42501' } });
      const reversao = new Error('Reverter transferência');
      await expect(db.executarComoUsuario({ idUsuario: titular, idOrganizacao: org }, () => db.db.transaction(async tx => {
        await tx.execute(sql`SELECT buffs_transferir_titularidade(${fazenda}::uuid, ${novo}::uuid)`);
        expect((await tx.execute(sql`
          SELECT id_titular_anterior, id_usuario FROM auditoriaorganizacao WHERE tipo = ${tipo}
        `)).rows).toEqual([{ id_titular_anterior: titular, id_usuario: novo }]);
        throw reversao;
      }))).rejects.toBe(reversao);
      await consultar(novo, fazenda).expect(404);
      await historico().expect(200).expect([]);

      await transferir(titular, fazenda, novo).expect(204);
      await consultar(novo, fazenda).expect(200).expect(({ body }) => expect(body.idDono).toBe(novo));
      await editar(novo, fazenda).expect(200);
      await transferir(novo, fazenda, titular).expect(403);
      await consultar(titular, fazenda).expect(200);
      await editar(titular, fazenda).expect(404);
      await api.get('/organizacoes/membros').set('Authorization', tokens.get(admin)!).set('X-Organizacao-Id', org)
        .query({ idPropriedade: fazenda }).expect(200).expect(({ body }) => expect(body.data).toEqual(expect.arrayContaining([
          expect.objectContaining({ idUsuario: titular, propriedades: expect.arrayContaining([
            expect.objectContaining({ idPropriedade: fazenda, cargo: 'VETERINARIO' }),
          ]) }),
          expect.objectContaining({ idUsuario: novo, cargo: 'MEMBRO', propriedades: [
            expect.objectContaining({ idPropriedade: fazenda, cargo: 'PROPRIETARIO' }),
          ] }),
        ])));
      await historico().query({ idPropriedade: fazenda, idUsuario: novo, cursor: 'inicio' }).expect(200)
        .expect(({ body }) => expect(body.data).toEqual([expect.objectContaining({
          tipo, idOrganizacao: org, idAtor: titular, idUsuario: novo, idTitularAnterior: titular, idPropriedade: fazenda,
        })]));
      await historico(outraOrg).expect(200).expect([]);
      expect((await dadosPropriedade(fora)).rows).toEqual([{ id_dono: admin, id_organizacao: outraOrg, deleted_at: null }]);

      const transferencias = await disputar(() => [transferir(titular, corrida, novo), transferir(titular, corrida, alternativo)]);
      expect([...transferencias].sort()).toEqual([204, 403]);
      const vencedor = transferencias[0] === 204 ? novo : alternativo;
      await consultar(vencedor, corrida).expect(200);
      await consultar(titular, corrida).expect(404);
      await historico().query({ idPropriedade: corrida }).expect(200)
        .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idUsuario: vencedor })]));

      const disputaSaida = await disputar(() => [transferir(titular, fazendaSaida, saindo), sair(saindo)]);
      const transferida = disputaSaida[0] === 204;
      expect(disputaSaida).toEqual(transferida ? [204, 409] : [404, 204]);
      expect((await dadosPropriedade(fazendaSaida)).rows).toEqual([{
        id_dono: transferida ? saindo : titular, id_organizacao: org, deleted_at: null,
      }]);
      await historico().query({ idPropriedade: fazendaSaida }).expect(200).expect(({ body }) =>
        expect(body).toEqual(transferida ? [expect.objectContaining({ idUsuario: saindo })] : []));
      if (!transferida) await transferir(titular, fazendaSaida, novo).expect(204);

      const { rows: [antes] } = await dadosPropriedade(arquivada);
      await transferir(titular, arquivada, novo).expect(204);
      expect((await dadosPropriedade(arquivada)).rows).toEqual([{ ...antes, id_dono: novo }]);
      await consultar(novo, arquivada).expect(404);
      await sair(titular).expect(204);
      await api.get('/organizacoes').set('Authorization', tokens.get(titular)!).expect(200)
        .expect(({ body }) => expect(body.map(item => item.idOrganizacao)).toEqual([outraOrg]));
    } finally {
      await app.close();
    }
  }, 20000);

  it('restaura e audita a propriedade preservando vínculos, exclusões na sincronização e o titular atual', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    const bancoApi = new Pool({ connectionString: urlApi.href });
    try {
      await app.init();
      const [org, outraOrg, titular, sucessor, membro, revogado, fazenda, disputa, fora, doMembro, ativo, excluido, externo] =
        Array.from({ length: 13 }, () => randomUUID());
      const contas = [titular, sucessor, membro, revogado];
      await pool.query(`
        INSERT INTO usuario (id_usuario,auth_id,cargo)
        SELECT id, 'restauracao-' || id, 'FUNCIONARIO' FROM unnest($1::uuid[]) AS conta(id)
      `, [contas]);
      await pool.query("INSERT INTO organizacao (id_organizacao,nome) VALUES ($1,'Restauração A'),($2,'Restauração B')", [org, outraOrg]);
      await pool.query(`
        INSERT INTO usuarioorganizacao (id_organizacao,id_usuario,cargo)
        VALUES ($1,$3,'ADMIN'),($1,$4,'ADMIN'),($1,$5,'MEMBRO'),($1,$6,'MEMBRO'),($2,$3,'ADMIN')
      `, [org, outraOrg, ...contas]);
      await pool.query(`
        INSERT INTO propriedade (id_propriedade,id_organizacao,id_dono,deleted_at)
        VALUES ($1,$5,$7,NULL),($2,$5,$7,'2025-05-01'),($3,$6,$7,'2025-05-01'),($4,$5,$8,'2025-05-01')
      `, [fazenda, disputa, fora, doMembro, org, outraOrg, titular, membro]);
      await pool.query(`
        INSERT INTO usuariopropriedade (id_usuario,id_propriedade,id_organizacao,cargo)
        VALUES ($1,$3,$4,'VETERINARIO'),($2,$3,$4,'FUNCIONARIO')
      `, [membro, revogado, fazenda, org]);
      await pool.query(`
        INSERT INTO bufalo (id_bufalo,id_propriedade,status,dt_nascimento,updated_at,deleted_at) VALUES
          ($1,$4,true,'2020-01-01','2025-04-01',NULL),
          ($2,$4,true,'2020-01-01','2025-04-03','2025-04-03'),
          ($3,$5,true,'2020-01-01','2025-04-03',NULL)
      `, [ativo, excluido, externo, fazenda, fora]);

      const api = request(app.getHttpServer());
      const tokens = new Map<string, string>(contas.map(id => [id, 'Bearer ' + sign({ sub: 'restauracao-' + id }, segredo)]));
      const restaurar = (ator: string, propriedade: string) => api.patch(`/propriedades/${propriedade}/restaurar`)
        .set('Authorization', tokens.get(ator)!).set('X-Organizacao-Id', org);
      const listar = (ator: string) => api.get('/propriedades').set('Authorization', tokens.get(ator)!)
        .set('X-Organizacao-Id', org);
      const sincronizar = (ator: string, propriedade: string, updatedAt?: string) =>
        api.get('/sync/bufalos').set('Authorization', tokens.get(ator)!).set('X-Organizacao-Id', org)
          .query({ propriedadeId: propriedade, ...(updatedAt ? { updated_at: updatedAt } : {}) });
      const tipo = 'PROPRIEDADE_RESTAURADA';
      const historico = (ator: string, idPropriedade: string, organizacao = org) => api.get('/organizacoes/auditoria')
        .set('Authorization', tokens.get(ator)!).set('X-Organizacao-Id', organizacao).query({ tipo, idPropriedade, cursor: 'inicio' });

      await sincronizar(membro, fazenda).expect(200);
      await api.delete(`/usuarios/funcionarios/${revogado}/propriedade/${fazenda}`)
        .set('Authorization', tokens.get(titular)!).set('X-Organizacao-Id', org).expect(200);
      await api.delete('/propriedades/' + fazenda).set('Authorization', tokens.get(titular)!).set('X-Organizacao-Id', org).expect(204);
      const { rows: [remocao] } = await pool.query('SELECT updated_at::text FROM propriedade WHERE id_propriedade = $1', [fazenda]);
      await listar(titular).expect(200).expect(({ body }) => expect(body.propriedades).toEqual([]));
      await sincronizar(titular, fazenda).expect(404);
      await sincronizar(membro, fazenda).expect(404);
      await restaurar(sucessor, fazenda).expect(403);
      await restaurar(membro, doMembro).expect(403);
      await restaurar(titular, fora).expect(404);

      const db = app.get(DatabaseService);
      await expect(db.executarComoUsuario({ idUsuario: titular, idOrganizacao: org }, () => db.db.execute(sql`
        UPDATE propriedade SET deleted_at = NULL WHERE id_propriedade = ${fazenda}
      `))).rejects.toMatchObject({ cause: { code: '42501' } });
      const reversao = new Error('Reverter restauração');
      await expect(db.executarComoUsuario({ idUsuario: titular, idOrganizacao: org }, () => db.db.transaction(async tx => {
        await tx.execute(sql`SELECT buffs_restaurar_propriedade(${fazenda}::uuid)`);
        expect((await tx.execute(sql`
          SELECT id_ator FROM auditoriaorganizacao WHERE tipo = ${tipo} AND id_propriedade = ${fazenda}
        `)).rows).toEqual([{ id_ator: titular }]);
        throw reversao;
      }))).rejects.toBe(reversao);
      await sincronizar(titular, fazenda).expect(404);
      await historico(titular, fazenda).expect(200).expect({ data: [], proximoCursor: null });

      await Promise.all([restaurar(titular, fazenda).expect(204), restaurar(titular, fazenda).expect(204)]);
      expect((await pool.query(`
        SELECT deleted_at, updated_at > $2::timestamptz AS atualizado FROM propriedade WHERE id_propriedade = $1
      `, [fazenda, remocao.updated_at])).rows).toEqual([{ deleted_at: null, atualizado: true }]);
      await listar(titular).expect(200)
        .expect(({ body }) => expect(body.propriedades).toEqual([expect.objectContaining({ idPropriedade: fazenda })]));
      await listar(membro).expect(200)
        .expect(({ body }) => expect(body.propriedades).toEqual([expect.objectContaining({ idPropriedade: fazenda })]));
      await listar(revogado).expect(200).expect(({ body }) => expect(body.propriedades).toEqual([]));
      await sincronizar(revogado, fazenda).expect(404);
      await sincronizar(titular, fora).expect(404);
      await sincronizar(membro, fazenda).expect(200).expect(({ body }) => expect(body).toEqual([
        expect.objectContaining({ idBufalo: excluido, deletedAt: expect.any(String) }),
        expect.objectContaining({ idBufalo: ativo, deletedAt: null }),
      ]));
      await sincronizar(titular, fazenda, '2025-04-02T00:00:00Z').expect(200)
        .expect(({ body }) => expect(body).toEqual([expect.objectContaining({ idBufalo: excluido, deletedAt: expect.any(String) })]));
      await api.get('/bufalos').query({ page: 1, limit: 10 }).set('Authorization', tokens.get(titular)!).set('X-Organizacao-Id', org)
        .expect(200).expect(({ body }) => expect(body.data).toEqual([expect.objectContaining({ idBufalo: ativo })]));
      await historico(titular, fazenda).expect(200).expect(({ body }) => {
        expect(body.data).toEqual([expect.objectContaining({ tipo, idOrganizacao: org, idAtor: titular, idUsuario: titular, idPropriedade: fazenda })]);
        expect(body.proximoCursor).toBeNull();
      });
      await historico(titular, fazenda, outraOrg).expect(200).expect({ data: [], proximoCursor: null });

      // A transferência já mudou o titular na transação que ainda detém o lock.
      const escritor = await bancoApi.connect();
      let tentativa: Promise<request.Response> | undefined;
      let aguardou = false;
      try {
        await escritor.query('BEGIN');
        await escritor.query("SELECT set_config('buffs.usuario_id',$1,true), set_config('buffs.organizacao_id',$2,true)", [titular, org]);
        await escritor.query('SELECT buffs_transferir_titularidade($1,$2)', [disputa, sucessor]);
        tentativa = Promise.resolve(restaurar(titular, disputa));
        for (let i = 0; i < 100; i++) {
          const { rows: [atividade] } = await pool.query(`
            SELECT EXISTS (SELECT FROM pg_stat_activity
              WHERE usename = $1 AND wait_event_type = 'Lock' AND query LIKE '%buffs_restaurar_propriedade%') AS aguardando
          `, [loginApi]);
          if (atividade.aguardando) { aguardou = true; break; }
          await esperar(20);
        }
        await escritor.query('COMMIT');
      } finally {
        try { await escritor.query('ROLLBACK'); } finally { escritor.release(); }
      }
      expect((await tentativa!).status).toBe(403);
      expect(aguardou).toBe(true);
      await historico(titular, disputa).expect(200).expect({ data: [], proximoCursor: null });
      await sincronizar(sucessor, disputa).expect(404);
      await restaurar(sucessor, disputa).expect(204);
      await sincronizar(sucessor, disputa).expect(200).expect([]);
      await historico(sucessor, disputa).expect(200).expect(({ body }) =>
        expect(body.data).toEqual([expect.objectContaining({ idAtor: sucessor, idUsuario: sucessor, idPropriedade: disputa })]));
    } finally {
      await bancoApi.end();
      await app.close();
    }
  }, 20000);

  it('isola as planilhas de búfalos por organização e indica as linhas com brinco duplicado', async () => {
    const segredo = 'segredo-local-de-teste';
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService).useValue(new ConfigService({ DATABASE_URL: urlApi.href, SUPABASE_JWT_SECRET: segredo }))
      .overrideProvider(SupabaseService).useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    try {
      await app.init();
      const db = app.get(DatabaseService);
      const { rows: [papel] } = await db.db.execute(sql`
        SELECT session_user AS login, row_security_active('bufalo') AS rls
      `);
      expect(papel).toEqual({ login: loginApi, rls: true });

      await pool.query("UPDATE bufalo SET nome = 'Cadastro A', brinco = 'CAD-001' WHERE id_bufalo = $1", [animalA]);
      await pool.query("UPDATE bufalo SET nome = 'Cadastro B', brinco = 'CAD-002' WHERE id_bufalo = $1", [animalB]);
      const api = request(app.getHttpServer());
      const tokenA = 'Bearer ' + sign({ sub: 'auth-dono-a' }, segredo);
      const tokenB = 'Bearer ' + sign({ sub: 'auth-dono-b' }, segredo);
      const rota = (propriedade: string) => `/propriedades/${propriedade}/data-ingestion/bufalos`;
      const mimeXlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const planilha = async (linhas: string[][]) => {
        const arquivo = new ExcelJS.Workbook();
        const aba = arquivo.addWorksheet('Búfalos');
        aba.addRow(['nome', 'brinco', 'sexo', 'idGrupo']);
        aba.addRows(linhas);
        return Buffer.from(await arquivo.xlsx.writeBuffer());
      };
      const importar = (propriedade: string, token: string, organizacao: string, arquivo: Buffer) =>
        api.post(rota(propriedade)).set('Authorization', token).set('X-Organizacao-Id', organizacao)
          .attach('file', arquivo, { filename: 'bufalos.xlsx', contentType: mimeXlsx });
      const exportar = (propriedade: string, token: string, organizacao: string) =>
        api.get(rota(propriedade) + '/export').set('Authorization', token).set('X-Organizacao-Id', organizacao);

      const planilhaCruzada = await planilha([['Gravação indevida', 'ERR-001', 'F']]);
      for (const [propriedade, token, organizacao] of [
        [fazendaB, tokenA, orgA], [fazendaA, tokenB, orgB], [fazendaA, tokenB, orgA],
      ]) {
        await importar(propriedade, token, organizacao, planilhaCruzada).expect(403);
        await exportar(propriedade, token, organizacao).expect(403);
      }

      const planilhaB = await planilha([['Novo B', 'COM-001', 'F']]);
      await importar(fazendaB, tokenB, orgB, planilhaB).expect(200)
        .expect({ totalRows: 1, imported: 1, skipped: 0, errors: [], warnings: [] });

      const planilhaA = await planilha([
        ['Novo A', 'COM-001', 'F'],
        [],
        ['Repetido A', ' com-001 ', 'M'],
        ['Já cadastrado', 'CAD-001', 'F'],
        ['Outra repetição', 'COM-001', 'F'],
        ['Outro A', 'NOV-001', 'M'],
      ]);
      const { body } = await importar(fazendaA, tokenA, orgA, planilhaA).expect(200);
      expect(body).toEqual({
        totalRows: 5, imported: 2, skipped: 3, warnings: [],
        errors: [
          { row: 4, field: 'brinco', value: 'com-001', message: expect.stringContaining('3 ocorrências do brinco "com-001"') },
          { row: 5, field: 'brinco', value: 'CAD-001', message: expect.stringContaining('2 ocorrências do brinco "CAD-001"') },
          { row: 6, field: 'brinco', value: 'COM-001', message: expect.stringContaining('3 ocorrências do brinco "COM-001"') },
        ],
      });

      await pool.query(`
        INSERT INTO bufalo (id_propriedade, nome, brinco, deleted_at)
        SELECT $1, 'Animal ' || numero, 'P-' || numero, CASE WHEN numero = 1002 THEN now() END
        FROM generate_series(1, 1002) numero
      `, [fazendaA]);

      const lerExportacao = async (propriedade: string, token: string, organizacao: string) => {
        const { body: arquivo, headers } = await exportar(propriedade, token, organizacao).responseType('blob')
          .expect(200)
          .expect('Content-Type', mimeXlsx)
          .expect('Content-Disposition', 'attachment; filename="bufalos.xlsx"')
          .expect('Cache-Control', 'private, no-store');
        expect(Number(headers['content-length'])).toBe(arquivo.length);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(arquivo);
        const [aba] = workbook.worksheets;
        expect([aba.getCell('A1').value, aba.getCell('B1').value]).toEqual(['nome', 'brinco']);
        const linhas: string[][] = [];
        aba.eachRow((linha, numero) => {
          if (numero > 1) linhas.push([linha.getCell(1).text, linha.getCell(2).text]);
        });
        return linhas.sort();
      };
      const [arquivoA, arquivoB] = await Promise.all([
        lerExportacao(fazendaA, tokenA, orgA),
        lerExportacao(fazendaB, tokenB, orgB),
      ]);
      const animaisPaginados = Array.from({ length: 1001 }, (_, i) => ['Animal ' + (i + 1), 'P-' + (i + 1)]);
      expect(arquivoA).toEqual([
        ['Cadastro A', 'CAD-001'], ['Novo A', 'COM-001'], ['Outro A', 'NOV-001'], ...animaisPaginados,
      ].sort());
      expect(arquivoB).toEqual([['Cadastro B', 'CAD-002'], ['Novo B', 'COM-001']]);

      const cadastrosMistos = await planilha([
        ['Nome excede o limite do banco', 'INV-001', 'F'],
        ['Grupo externo', 'EXT-001', 'F', grupoB],
        ['Válido no lote', 'VAL-001', 'F'],
      ]);
      await importar(fazendaA, tokenA, orgA, cadastrosMistos).expect(200)
        .expect(({ body: resultado }) => {
          expect(resultado).toMatchObject({ totalRows: 3, imported: 1, skipped: 2 });
          expect(resultado.errors).toEqual([
            expect.objectContaining({ row: 2, message: 'Não foi possível cadastrar o búfalo; confira os dados e referências.' }),
            expect.objectContaining({ row: 3, message: 'idGrupo não pertence à propriedade.' }),
          ]);
        });

      const concorrenteA = await planilha([['Concorrente A', 'CON-001', 'F']]);
      const concorrenteB = await planilha([[], ['Concorrente B', ' con-001 ', 'F']]);
      const rebanho = app.get(BufaloService);
      const criarLote = rebanho.criarLotePlanilha.bind(rebanho);
      let liberar!: () => void;
      const barreira = new Promise<void>(resolve => { liberar = resolve; });
      let expirou = false;
      const prazo = setTimeout(() => { expirou = true; liberar(); }, 5000);
      let chegaram = 0;
      const observador = jest.spyOn(rebanho, 'criarLotePlanilha').mockImplementation(async (...args) => {
        if (++chegaram === 2) liberar();
        await barreira;
        return criarLote(...args);
      });
      try {
        // As duas requisições leem os brincos antes que qualquer lote possa gravar.
        const [respostaA, respostaB] = await Promise.all([
          importar(fazendaA, tokenA, orgA, concorrenteA).expect(200),
          importar(fazendaA, tokenA, orgA, concorrenteB).expect(200),
        ]);
        expect(expirou).toBe(false);
        expect(observador).toHaveBeenCalledTimes(2);
        expect(respostaA.body.imported + respostaB.body.imported).toBe(1);
        expect(respostaA.body.skipped + respostaB.body.skipped).toBe(1);
        const perdeuA = respostaA.body.skipped === 1;
        const perdedora = perdeuA ? respostaA.body : respostaB.body;
        const brinco = perdeuA ? 'CON-001' : 'con-001';
        expect(perdedora.errors).toEqual([{
          row: perdeuA ? 2 : 3,
          field: 'brinco',
          value: brinco,
          message: expect.stringContaining(`Já existe um cadastro com o brinco "${brinco}"`),
        }]);
        expect((await pool.query(
          "SELECT id_propriedade FROM bufalo WHERE lower(btrim(brinco)) = 'con-001' AND deleted_at IS NULL",
        )).rows).toEqual([{ id_propriedade: fazendaA }]);
      } finally {
        clearTimeout(prazo);
        observador.mockRestore();
      }
    } finally {
      await app.close();
    }
  }, 20000);
});
