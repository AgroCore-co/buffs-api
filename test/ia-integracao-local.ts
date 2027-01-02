import { ChildProcess, execFile, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { createServer as criarHttp, request } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as esperar } from 'node:timers/promises';
import { promisify } from 'node:util';
import { sign } from 'jsonwebtoken';

const executar = promisify(execFile);

async function portaLocal(): Promise<number> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const endereco = server.address();
      server.close(() => typeof endereco === 'object' && endereco ? resolve(endereco.port) : reject(new Error('Sem porta local.')));
    });
  });
}

async function aguardarHttp(url: string, processo?: ChildProcess, headers?: Record<string, string>): Promise<void> {
  for (let i = 0; i < 80; i++) {
    if (processo && (!processo.pid || processo.exitCode !== null || processo.signalCode)) break;
    try {
      const resposta = await fetch(url, { headers, signal: AbortSignal.timeout(500) });
      if (resposta.ok) return;
    } catch {
      // O serviço ainda pode estar abrindo o socket.
    }
    await esperar(100);
  }
  throw new Error(`Serviço de integração indisponível em ${url}`);
}

async function encerrar(processo: ChildProcess | undefined): Promise<void> {
  if (!processo?.pid || processo.exitCode !== null || processo.signalCode) return;
  await new Promise<void>(resolve => {
    const prazo = setTimeout(() => processo.kill('SIGKILL'), 3000);
    processo.once('exit', () => { clearTimeout(prazo); resolve(); });
    processo.kill('SIGTERM');
  });
}

export async function prepararIaLocal(databaseUrl: string, esquema: string, python: string) {
  if (new URL(databaseUrl).hostname !== '127.0.0.1') throw new Error('A integração da IA exige o PostgreSQL em loopback.');
  const [portaRest, portaIa] = await Promise.all([portaLocal(), portaLocal()]);
  const container = `buffs-postgrest-${randomUUID()}`;
  const segredoJWT = randomBytes(32).toString('hex');
  const token = sign({ role: 'service_role' }, segredoJWT);
  const chave = randomBytes(24).toString('hex');
  const urlRest = `http://127.0.0.1:${portaRest}`;
  const urlIa = `http://127.0.0.1:${portaIa}`;
  // O Supabase publica o PostgREST sob /rest/v1. O PostgREST local usa a raiz.
  const gateway = criarHttp((entrada, saida) => {
    const prefixo = '/rest/v1';
    if (entrada.method !== 'GET' || !entrada.url?.startsWith(prefixo + '/')) {
      saida.writeHead(404).end();
      return;
    }
    const consulta = request({
      hostname: '127.0.0.1', port: portaRest, path: entrada.url.slice(prefixo.length),
      headers: { authorization: entrada.headers.authorization ?? '' },
    }, resposta => {
      saida.writeHead(resposta.statusCode ?? 502, resposta.headers);
      resposta.pipe(saida);
    });
    consulta.on('error', () => saida.writeHead(502).end());
    consulta.end();
  });
  let processo: ChildProcess | undefined;

  const fechar = async () => {
    try {
      await encerrar(processo);
    } finally {
      try {
        if (gateway.listening) await new Promise<void>((resolve, reject) => gateway.close(erro => erro ? reject(erro) : resolve()));
      } finally {
        await executar('docker', ['stop', '--time', '2', container]);
      }
    }
  };

  await executar('docker', [
    'run', '--detach', '--rm', '--network', 'host', '--name', container,
    '--env', 'PGRST_DB_URI', '--env', 'PGRST_DB_SCHEMAS', '--env', 'PGRST_DB_ANON_ROLE',
    '--env', 'PGRST_SERVER_HOST', '--env', 'PGRST_SERVER_PORT', '--env', 'PGRST_JWT_SECRET',
    'postgrest/postgrest:v12.2.3',
  ], {
    env: {
      ...process.env, PGRST_DB_URI: databaseUrl, PGRST_DB_SCHEMAS: esquema, PGRST_DB_ANON_ROLE: 'anon',
      PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: String(portaRest), PGRST_JWT_SECRET: segredoJWT,
    },
  });

  try {
    await aguardarHttp(`${urlRest}/propriedade?select=id_propriedade&limit=1`, undefined, { Authorization: `Bearer ${token}` });
    await new Promise<void>((resolve, reject) => {
      gateway.once('error', reject);
      gateway.listen(0, '127.0.0.1', resolve);
    });
  } catch (erro) {
    await fechar();
    throw erro;
  }

  const endereco = gateway.address();
  if (!endereco || typeof endereco === 'string') {
    await fechar();
    throw new Error('Gateway PostgREST local indisponível.');
  }
  return {
    chave, urlIa,
    iniciar: async () => {
      processo = spawn(python, ['-m', 'uvicorn', 'buffs_ia.main:app', '--host', '127.0.0.1', '--port', String(portaIa)], {
        cwd: resolve(process.env.BUFFS_IA_DIR || '../buffs-ia'),
        env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${endereco.port}`, SUPABASE_SERVICE_ROLE_KEY: token, IA_INTERNAL_KEY: chave },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let diagnostico = '';
      processo.once('error', erro => { diagnostico = erro.message; });
      processo.stderr?.on('data', dados => { diagnostico = (diagnostico + String(dados)).slice(-2000); });
      try {
        await aguardarHttp(`${urlIa}/health`, processo);
      } catch {
        throw new Error(`O FastAPI local não iniciou. ${diagnostico}`);
      }
    },
    desligar: () => encerrar(processo),
    fechar,
  };
}
