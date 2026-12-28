import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuthHelperService } from '../../core/services/auth-helper.service';
import { VacinacaoRepositoryDrizzle } from './vacinacao/repositories';
import { VacinacaoService } from './vacinacao/vacinacao.service';
import { DadosZootecnicosRepositoryDrizzle } from './dados-zootecnicos/repositories';
import { DadosZootecnicosService } from './dados-zootecnicos/dados-zootecnicos.service';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../../database/schema';
import * as relations from '../../database/relations';
import { DadosSanitariosRepositoryDrizzle } from './dados-sanitarios/repositories';
import { MedicamentosRepositoryDrizzle } from './medicamentos/repositories';

const url = process.env.BUFFS_TEST_DATABASE_URL;
(url ? describe : describe.skip)('isolamento de listagens sanitárias no PostgreSQL', () => {
  let admin: Pool;
  let pool: Pool;
  let sanitarios: DadosSanitariosRepositoryDrizzle;
  let medicamentos: MedicamentosRepositoryDrizzle;
  let vacinacao: VacinacaoService;
  let zootecnia: DadosZootecnicosService;
  const namespace = `teste_tenant_${randomUUID().replace(/-/g, '')}`;
  const propA = randomUUID(), propB = randomUUID(), animalA = randomUUID(), animalB = randomUUID();
  const medA = randomUUID(), medB = randomUUID(), sanA = randomUUID(), sanB = randomUUID(), removidoB = randomUUID(), inconsistente = randomUUID();

  beforeAll(async () => {
    admin = new Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA "${namespace}"`);
    pool = new Pool({ connectionString: url, options: `-c search_path=${namespace}` });
    await pool.query(`CREATE TABLE bufalo (id_bufalo uuid PRIMARY KEY, id_propriedade uuid, nome varchar, brinco varchar, deleted_at timestamptz);
      CREATE TABLE medicacoes (id_medicacao uuid PRIMARY KEY, tipo_tratamento varchar, medicacao varchar, descricao varchar, id_propriedade uuid, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz);
      CREATE TABLE dadossanitarios (id_sanit uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_propriedade uuid, id_bufalo uuid, id_usuario uuid, id_medicao uuid, dt_aplicacao timestamptz, dosagem numeric, unidade_medida varchar, doenca varchar, necessita_retorno boolean, dt_retorno timestamptz, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz, observacao varchar);
      CREATE TABLE dadoszootecnicos (
        id_zootec uuid PRIMARY KEY DEFAULT gen_random_uuid(), id_bufalo uuid, id_usuario uuid, peso numeric,
        condicao_corporal numeric, cor_pelagem varchar, formato_chifre varchar, porte_corporal varchar, dt_registro timestamptz,
        tipo_pesagem varchar, created_at timestamptz, updated_at timestamptz, deleted_at timestamptz
      )`);
    await pool.query('INSERT INTO bufalo (id_bufalo,id_propriedade,nome) VALUES ($1,$2,$3),($4,$5,$6)', [animalA, propA, 'A', animalB, propB, 'B']);
    await pool.query('INSERT INTO medicacoes (id_medicacao,id_propriedade,medicacao) VALUES ($1,$2,$3),($4,$5,$6)', [medA, propA, 'A', medB, propB, 'B']);
    await pool.query('INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao,dt_aplicacao,deleted_at) VALUES ($1,$2,$3,now(),null),($4,$5,$6,now(),null),($7,$5,$6,now(),now())', [sanA, animalA, medA, sanB, animalB, medB, removidoB]);
    await pool.query('INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao,dt_aplicacao) VALUES ($1,$2,$3,now())', [inconsistente, animalA, medB]);
    const db = drizzle(pool, { schema: { ...schema, ...relations } });
    sanitarios = new DadosSanitariosRepositoryDrizzle({ db } as any);
    medicamentos = new MedicamentosRepositoryDrizzle({ db } as any);
    const auth = new AuthHelperService(
      { buscarPorAuthId: async (id: string) => ({ idUsuario: id }) } as any,
      { listarPropriedadesAtivasPorUsuario: async () => [] } as any,
      { listarPorDono: async (id: string) => [id] } as any,
      {} as any,
    );
    vacinacao = new VacinacaoService(new VacinacaoRepositoryDrizzle(sanitarios, { db } as any), auth);
    zootecnia = new DadosZootecnicosService(new DadosZootecnicosRepositoryDrizzle({ db } as any), auth);
  });
  afterAll(async () => {
    if (pool) await pool.end();
    if (admin) { await admin.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`); await admin.end(); }
  });
  it('isola medicações ativas e históricas por propriedade', async () => {
    expect((await medicamentos.findAll([propA])).map(x => x.idMedicacao)).toEqual([medA]);
    expect((await medicamentos.findAllWithDeleted([propB])).map(x => x.idMedicacao)).toEqual([medB]);
    expect(await medicamentos.findAll([])).toEqual([]);
  });
  it('isola registros e contagem, inclusive removidos', async () => {
    const resultA = await sanitarios.findAll(10, 0, [propA]);
    const resultB = await sanitarios.findAll(10, 0, [propB]);
    expect(await sanitarios.findById(inconsistente)).toBeNull();
    expect((await sanitarios.findAllWithDeleted([propA])).map(x => x.idSanit)).toEqual([sanA]);
    expect(resultA.total).toBe(1);
    expect(resultA.data.map(x => x.idSanit)).toEqual([sanA]);
    expect(resultB.total).toBe(1);
    expect(resultB.data.map(x => x.idSanit)).toEqual([sanB]);
    expect((await sanitarios.findAllWithDeleted([propB])).map(x => x.idSanit).sort()).toEqual([sanB, removidoB].sort());
    expect(await sanitarios.findAll(10, 0, [])).toEqual({ data: [], total: 0 });
  });

  it('isola vacinações e seus totais e bloqueia tratamento comum e medicação de outra propriedade', async () => {
    const vacinaA = randomUUID();
    const vacinaB = randomUUID();
    await pool.query(
      "INSERT INTO medicacoes (id_medicacao,id_propriedade,medicacao,tipo_tratamento) VALUES ($1,$2,'Vacina A','Vacinação'),($3,$4,'Vacina B','VACINACAO')",
      [vacinaA, propA, vacinaB, propB],
    );
    const dto = { idMedicacao: vacinaA, dtAplicacao: '2026-01-01' };
    const registroA = await vacinacao.create(dto, animalA, propA);
    const registroB = await vacinacao.create({ ...dto, idMedicacao: vacinaB }, animalB, propB);

    await expect(vacinacao.create(dto, animalB, propA)).rejects.toThrow(NotFoundException);
    await expect(vacinacao.create({ ...dto, idMedicacao: vacinaB }, animalA, propA)).rejects.toThrow(BadRequestException);
    await expect(vacinacao.findAllByBufalo(animalB, {}, propA)).rejects.toThrow(NotFoundException);
    await expect(vacinacao.findOne(registroB.idSanit, propA)).rejects.toThrow(NotFoundException);
    await expect(vacinacao.findOne(sanA, propA)).rejects.toThrow(NotFoundException);
    await expect(vacinacao.remove(sanA, propA)).rejects.toThrow(NotFoundException);
    await expect(vacinacao.restore(removidoB, propB)).rejects.toThrow(NotFoundException);
    await expect(vacinacao.update(registroA.idSanit, { idMedicacao: vacinaB }, propA)).rejects.toThrow(BadRequestException);
    await expect(vacinacao.update(registroA.idSanit, { idMedicacao: medA }, propA)).rejects.toThrow(BadRequestException);
    await expect(vacinacao.update(registroB.idSanit, { dosagem: 2 }, propA)).rejects.toThrow(NotFoundException);

    expect((await vacinacao.findAllByBufalo(animalA, {}, propA)).meta.total).toBe(1);
    await expect(vacinacao.findOne(registroA.idSanit, propA)).resolves.toMatchObject({ idMedicao: vacinaA });
    await expect(vacinacao.update(registroA.idSanit, { dosagem: 2 }, propA)).resolves.toMatchObject({ dosagem: '2' });
    await vacinacao.remove(registroA.idSanit, propA);
    expect((await vacinacao.findAllWithDeleted(propA)).map(item => item.idSanit)).toEqual([registroA.idSanit]);
    await expect(vacinacao.restore(registroA.idSanit, propB)).rejects.toThrow(NotFoundException);
    await vacinacao.restore(registroA.idSanit, propA);
    await expect(vacinacao.findOne(registroA.idSanit, propA)).resolves.toMatchObject({ deletedAt: null });
  });

  it('isola dados zootécnicos nas leituras, gravações e restauração', async () => {
    const pesagem = { peso: 300, condicaoCorporal: 3, tipoPesagem: 'ROTINA' };
    const proprio = await zootecnia.create(pesagem, animalA, propA);
    const alheio = await zootecnia.create({ ...pesagem, peso: 400 }, animalB, propB);
    const id = alheio.idZootec;
    await expect(zootecnia.create(pesagem, animalB, propA)).rejects.toThrow(NotFoundException);
    await expect(zootecnia.findAllByBufalo(animalB, {}, propA)).rejects.toThrow(NotFoundException);
    await expect(zootecnia.findOne(id, propA)).rejects.toThrow(NotFoundException);
    await expect(zootecnia.update(id, { peso: 1 }, propA)).rejects.toThrow(NotFoundException);
    await expect(zootecnia.remove(id, propA)).rejects.toThrow(NotFoundException);
    await expect(zootecnia.findOne(id, propB)).resolves.toMatchObject({ peso: '400' });
    await expect(zootecnia.update(proprio.idZootec, { peso: 301 }, propA)).resolves.toMatchObject({ peso: '301' });

    await zootecnia.remove(id, propB);
    expect((await zootecnia.findAllWithDeleted(propA)).map(item => item.idZootec)).toEqual([proprio.idZootec]);
    await expect(zootecnia.restore(id, propA)).rejects.toThrow(NotFoundException);
    await zootecnia.restore(id, propB);
    const listagem = await zootecnia.findAllByBufalo(animalB, {}, propB);
    expect(listagem.meta.total).toBe(1);
    expect(listagem.data.map(item => item.idZootec)).toEqual([id]);
  });
});
