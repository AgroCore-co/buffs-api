import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, QueryConfig } from 'pg';
import * as schema from '../../database/schema';
import * as relations from '../../database/relations';

type Banco = NodePgDatabase<typeof schema & typeof relations>;
type Transacao = Parameters<Parameters<Banco['transaction']>[0]>[0];

interface ContextoSql {
  idUsuario: string;
  idOrganizacao: string;
  idJobPropriedade: string;
  ativo: boolean;
  transacao?: Transacao;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly contextoSql = new AsyncLocalStorage<ContextoSql>();
  private pool!: Pool;
  private banco!: Banco;
  private bancoComEscopo!: Banco;

  constructor(private readonly configService: ConfigService) {}

  get db(): Banco {
    const contexto = this.contextoSql.getStore();
    if (!contexto) return this.banco;
    if (!contexto.ativo) throw new Error('O contexto PostgreSQL já foi encerrado.');
    return contexto.transacao ?? this.bancoComEscopo;
  }

  async onModuleInit() {
    const databaseUrl = this.configService.get<string>('DATABASE_URL');
    if (!databaseUrl) throw new Error('DATABASE_URL is not defined in environment variables');

    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    const config = {
      schema: { ...schema, ...relations },
      logger: this.configService.get<string>('NODE_ENV') === 'development',
    };
    this.banco = drizzle(this.pool, config);
    this.bancoComEscopo = drizzle(new Proxy(this.pool, {
      get: (pool, chave) => {
        if (chave === 'query') return this.consultarComEscopo.bind(this);
        return Reflect.get(pool, chave, pool);
      },
    }), config);

    // As transações explícitas do Drizzle continuam agrupando as gravações e usando savepoints.
    this.bancoComEscopo.transaction = (executar, configuracao) => {
      const contexto = this.obterContexto();
      return this.banco.transaction(async tx => {
        await tx.execute(sql`SELECT
          set_config('buffs.usuario_id', ${contexto.idUsuario}, true),
          set_config('buffs.organizacao_id', ${contexto.idOrganizacao}, true),
          set_config('buffs.job_propriedade_id', ${contexto.idJobPropriedade}, true)`);
        return this.usarContexto({ ...contexto, transacao: tx }, () => executar(tx));
      }, configuracao);
    };

    try {
      const client = await this.pool.connect();
      client.release();
      this.logger.log('Conexão com PostgreSQL inicializada.');
    } catch (error) {
      this.logger.error('Falha ao conectar ao PostgreSQL.', error);
      throw error;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  executarComoUsuario<T>(escopo: { idUsuario: string; idOrganizacao: string | null }, executar: () => Promise<T>): Promise<T> {
    if (this.contextoSql.getStore()) throw new Error('Já existe um contexto PostgreSQL nesta execução.');
    return this.usarContexto({ idUsuario: escopo.idUsuario, idOrganizacao: escopo.idOrganizacao ?? '', idJobPropriedade: '', ativo: true }, executar);
  }

  executarJobNaPropriedade<T>(idPropriedade: string, executar: () => Promise<T>): Promise<T> {
    if (this.contextoSql.getStore()) throw new Error('Já existe um contexto PostgreSQL nesta execução.');
    return this.usarContexto({ idUsuario: '', idOrganizacao: '', idJobPropriedade: idPropriedade, ativo: true }, executar);
  }

  private async usarContexto<T>(contexto: ContextoSql, executar: () => Promise<T>): Promise<T> {
    try {
      // O Drizzle pode executar a consulta apenas quando seu thenable é aguardado.
      return await this.contextoSql.run(contexto, async () => executar());
    } finally {
      contexto.ativo = false;
    }
  }

  private obterContexto(): ContextoSql {
    const contexto = this.contextoSql.getStore();
    if (!contexto?.ativo) throw new Error('O contexto PostgreSQL já foi encerrado.');
    return contexto;
  }

  // Uma consulta avulsa ganha uma transação curta. Requisições que recebem arquivos
  // ou chamam serviços externos não reservam uma conexão enquanto aguardam essas etapas.
  private async consultarComEscopo(consulta: QueryConfig, parametros?: unknown[]) {
    const contexto = this.obterContexto();
    const cliente = await this.pool.connect();
    let descartar = false;
    try {
      await cliente.query('BEGIN');
      await cliente.query(
        `SELECT set_config('buffs.usuario_id', $1, true),
                set_config('buffs.organizacao_id', $2, true),
                set_config('buffs.job_propriedade_id', $3, true)`,
        [contexto.idUsuario, contexto.idOrganizacao, contexto.idJobPropriedade],
      );
      const resultado = await cliente.query(consulta, parametros);
      await cliente.query('COMMIT');
      return resultado;
    } catch (error) {
      try {
        await cliente.query('ROLLBACK');
      } catch {
        descartar = true;
      }
      throw error;
    } finally {
      cliente.release(descartar);
    }
  }

  async listarPropriedadesParaJobs() {
    const { rows } = await this.db.execute<{ id: string; nome: string }>(sql`SELECT id, nome FROM buffs_propriedades_para_jobs()`);
    return rows;
  }

  getDb() {
    return this.db;
  }

  getPool() {
    return this.pool;
  }
}
