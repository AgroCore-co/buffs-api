import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { sign } from 'jsonwebtoken';
import request = require('supertest');
import { AppModule } from '../../../app.module';
import { DatabaseService } from '../../../core/database/database.service';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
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

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'buffs_api') THEN CREATE ROLE buffs_api; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      END $$;
    `);
    await admin.query('CREATE SCHEMA "' + namespace + '"');
    pool = new Pool({ connectionString: url, options: '-c search_path=' + namespace });
    await pool.query(`
      CREATE TABLE usuario (
        id_usuario uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_id varchar NOT NULL UNIQUE,
        nome varchar, email varchar, telefone varchar, cargo varchar, id_endereco uuid,
        created_at timestamptz, updated_at timestamptz
      );
      CREATE TABLE endereco (id_endereco uuid PRIMARY KEY, deleted_at timestamptz);
      CREATE TABLE propriedade (
        id_propriedade uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_dono uuid REFERENCES usuario, nome varchar NOT NULL DEFAULT 'Fazenda',
        id_endereco uuid, cnpj varchar, p_abcb boolean, tipo_manejo varchar,
        created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE usuariopropriedade (
        id_usuario uuid REFERENCES usuario, id_propriedade uuid REFERENCES propriedade,
        created_at timestamptz, PRIMARY KEY (id_usuario, id_propriedade)
      );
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
    await pool.query(`GRANT USAGE ON SCHEMA "${namespace}" TO buffs_api, anon, authenticated`);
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
      expect((await cliente.query('SELECT * FROM organizacao')).rowCount).toBe(2);
      for (const papel of ['anon', 'authenticated']) {
        await cliente.query('SET ROLE ' + papel);
        await expect(cliente.query('SELECT * FROM usuarioorganizacao')).rejects.toMatchObject({ code: '42501' });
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
    await pool.query(`
      GRANT SELECT ON usuario, usuariopropriedade TO buffs_api;
      GRANT SELECT, UPDATE ON endereco TO buffs_api;
      GRANT SELECT, INSERT, UPDATE ON propriedade TO buffs_api;
    `);
    const poolApi = new Pool({ connectionString: url, options: '-c search_path=' + namespace + ' -c role=buffs_api' });
    try {
      const modulo = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DatabaseService).useValue({ db: drizzle(poolApi, { schema }) })
        .overrideProvider(ConfigService).useValue(new ConfigService({ SUPABASE_JWT_SECRET: segredo }))
        .overrideProvider(SupabaseService).useValue({})
        .compile();
      const app = modulo.createNestApplication({ logger: false });
      try {
        await app.init();
        const api = request(app.getHttpServer());
        const bearer = 'Bearer ' + sign({ sub: 'auth-gerente' }, segredo);
        const dono = 'Bearer ' + sign({ sub: 'auth-dono-b' }, segredo);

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

        const novoDono = randomUUID();
        const enderecoProprio = randomUUID();
        const enderecoDeOutroDono = randomUUID();
        await pool.query("INSERT INTO usuario (id_usuario, auth_id, cargo) VALUES ($1, 'auth-novo-dono', 'PROPRIETARIO')", [novoDono]);
        await pool.query('INSERT INTO endereco (id_endereco, id_criador) VALUES ($1,$2),($3,$4)',
          [enderecoProprio, novoDono, enderecoDeOutroDono, donoB]);
        const novoBearer = 'Bearer ' + sign({ sub: 'auth-novo-dono' }, segredo);
        const dadosPropriedade = { nome: 'Primeira Fazenda', cnpj: '12.345.678/0001-99' };
        await api.post('/propriedades').set('Authorization', novoBearer)
          .send({ ...dadosPropriedade, idEndereco: enderecoDeOutroDono }).expect(403);
        expect(await organizacoes.listarDoUsuario(novoDono)).toEqual([]);
        const { body: criada } = await api.post('/propriedades').set('Authorization', novoBearer)
          .send({ ...dadosPropriedade, idEndereco: enderecoProprio }).expect(201);
        expect(await organizacoes.listarDoUsuario(novoDono)).toEqual([
          { idOrganizacao: criada.idOrganizacao, nome: dadosPropriedade.nome, cargo: 'ADMIN' },
        ]);
      } finally {
        await app.close();
      }
    } finally {
      await poolApi.end();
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
    await expect(organizacoes.removerMembro(orgA, gerente, funcionario)).rejects.toThrow(ForbiddenException);
    await organizacoes.removerMembro(orgA, donoA, funcionario);
    await expect(escopo.resolver(funcionario, orgA)).rejects.toThrow(ForbiddenException);
    expect(await escopo.resolver(funcionario, undefined)).toEqual({ idUsuario: funcionario, idOrganizacao: orgB });
    expect(await auth.getUserPropriedades(funcionario)).toEqual([fazendaB]);
  });

});
