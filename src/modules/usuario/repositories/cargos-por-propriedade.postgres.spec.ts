import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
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

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query('CREATE SCHEMA "' + namespace + '"');
    pool = new Pool({ connectionString: url, options: '-c search_path=' + namespace });
    await pool.query(`
      CREATE TABLE usuario (
        id_usuario uuid PRIMARY KEY DEFAULT gen_random_uuid(), auth_id varchar NOT NULL UNIQUE,
        nome varchar, email varchar, telefone varchar, cargo varchar, id_endereco uuid,
        created_at timestamptz, updated_at timestamptz
      );
      CREATE TABLE propriedade (id_propriedade uuid PRIMARY KEY, id_dono uuid, id_endereco uuid, deleted_at timestamptz);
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
    const db = { db: drizzle(pool) } as any;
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
});
