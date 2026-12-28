import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AuthHelperService } from '../../core/services/auth-helper.service';
import { PropriedadeRepositoryHelper } from '../usuario/repositories/helper/propriedade.repository.helper';
import { UsuarioPropriedadeRepositoryDrizzle } from '../usuario/repositories/usuario-propriedade.repository.drizzle';
import { ProducaoDiariaController } from './producao-diaria/producao-diaria.controller';
import { ProducaoDiariaService } from './producao-diaria/producao-diaria.service';
import { ProducaoDiariaRepositoryDrizzle } from './producao-diaria/repositories';
import { RetiradaController } from './retirada/retirada.controller';
import { RetiradaService } from './retirada/retirada.service';
import { RetiradaRepositoryDrizzle } from './retirada/repositories';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('isolamento de propriedades nas listagens de produção', () => {
  const schema = 'teste_producao_' + randomUUID().replace(/-/g, '');
  const donoA = randomUUID();
  const donoB = randomUUID();
  const funcionario = randomUUID();
  const propriedadeA = randomUUID();
  const propriedadeA2 = randomUUID();
  const propriedadeB = randomUUID();
  const propriedadeRemovida = randomUUID();
  const perfis = new Map([['auth-a', donoA], ['auth-b', donoB], ['auth-funcionario', funcionario]]);
  let admin: Pool;
  let pool: Pool;
  let auth: AuthHelperService;
  let producao: ProducaoDiariaController;
  let retirada: RetiradaController;

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query('CREATE SCHEMA "' + schema + '"');
    pool = new Pool({ connectionString: url, options: '-c search_path=' + schema });
    await pool.query(`
      CREATE TABLE propriedade (id_propriedade uuid PRIMARY KEY, id_dono uuid, deleted_at timestamptz);
      CREATE TABLE usuariopropriedade (id_usuario uuid, id_propriedade uuid);
      CREATE TABLE estoqueleite (
        id_estoque uuid PRIMARY KEY, id_propriedade uuid, id_usuario uuid, quantidade numeric,
        dt_registro timestamptz, observacao text, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      );
      CREATE TABLE coleta (
        id_coleta uuid PRIMARY KEY, id_propriedade uuid, id_industria uuid, id_funcionario uuid,
        resultado_teste boolean, quantidade numeric, dt_coleta timestamptz, observacao text,
        created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      );
    `);
    await pool.query(
      'INSERT INTO propriedade VALUES ($1,$5,null),($2,$5,null),($3,$6,null),($4,$5,now())',
      [propriedadeA, propriedadeA2, propriedadeB, propriedadeRemovida, donoA, donoB],
    );
    const registros = [propriedadeA, propriedadeA2, propriedadeB, propriedadeRemovida, null, propriedadeA];
    for (const [index, propriedade] of registros.entries()) {
      const data = new Date(Date.UTC(2026, 0, index + 1));
      const removido = index === registros.length - 1 ? data : null;
      const valores = [randomUUID(), propriedade, data, removido];
      await pool.query('INSERT INTO estoqueleite (id_estoque,id_propriedade,dt_registro,deleted_at) VALUES ($1,$2,$3,$4)', valores);
      await pool.query('INSERT INTO coleta (id_coleta,id_propriedade,dt_coleta,deleted_at) VALUES ($1,$2,$3,$4)', valores);
    }

    const db = { db: drizzle(pool) } as any;
    const usuarios = {
      buscarPorAuthId: async (sub: string) => ({ idUsuario: perfis.get(sub) }),
    } as any;
    auth = new AuthHelperService(usuarios, new UsuarioPropriedadeRepositoryDrizzle(db), new PropriedadeRepositoryHelper(db), {} as any);
    const logger = { log: jest.fn(), logError: jest.fn(), logApiRequest: jest.fn() } as any;
    producao = new ProducaoDiariaController(new ProducaoDiariaService(new ProducaoDiariaRepositoryDrizzle(db), logger, auth), logger);
    retirada = new RetiradaController(new RetiradaService(new RetiradaRepositoryDrizzle(db), logger, auth), logger);
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) {
      try {
        await admin.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
      } finally {
        await admin.end();
      }
    }
  });

  it('recalcula o acesso após revogação e ignora vínculos com propriedade removida', async () => {
    await pool.query('INSERT INTO usuariopropriedade VALUES ($1,$2),($1,$3)', [funcionario, propriedadeA, propriedadeRemovida]);
    expect(await auth.getUserPropriedades(funcionario)).toEqual([propriedadeA]);
    await expect(auth.validatePropriedadeAccess(funcionario, propriedadeB)).rejects.toThrow(NotFoundException);

    await pool.query('DELETE FROM usuariopropriedade WHERE id_usuario = $1 AND id_propriedade = $2', [funcionario, propriedadeA]);
    await expect(auth.getUserPropriedades(funcionario)).rejects.toThrow(NotFoundException);
  });

  it.each(['produção diária', 'retiradas'])('restringe registros e totais de %s em todas as páginas', async (modulo) => {
    const controller = modulo === 'produção diária' ? producao : retirada;
    const listar = (sub: string, page: number) => controller.findAll({ page, limit: 1 }, { sub });
    const primeira = await listar('auth-a', 1);
    const segunda = await listar('auth-a', 2);
    const outraConta = await listar('auth-b', 1);

    expect(primeira.meta.total).toBe(2);
    expect(segunda.meta.total).toBe(2);
    expect(primeira.data.map((item) => item.id_propriedade)).toEqual([propriedadeA2]);
    expect(segunda.data.map((item) => item.id_propriedade)).toEqual([propriedadeA]);
    expect(outraConta.meta.total).toBe(1);
    expect(outraConta.data.map((item) => item.id_propriedade)).toEqual([propriedadeB]);
    await expect(listar('auth-funcionario', 1)).rejects.toThrow(NotFoundException);
  });
});
