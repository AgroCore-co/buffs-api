import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';

type Cenario = 'normal' | 'lenta' | 'indisponivel';

export async function comFalhasIa<T>(urlIa: string, executar: (controle: {
  url: string;
  cenario: (valor: Cenario) => void;
  chamadas: () => number;
}) => Promise<T>) {
  let atual: Cenario = 'normal';
  let chamadas = 0;
  const servidor = createServer(async (entrada, saida) => {
    chamadas++;
    if (atual === 'lenta') return; // O cliente precisa aplicar seu prazo e cancelar a requisição.
    if (atual === 'indisponivel') {
      saida.writeHead(503).end();
      return;
    }
    try {
      const resposta = await fetch(urlIa + entrada.url, {
        headers: Object.fromEntries(Object.entries(entrada.headers).filter(([chave, valor]) =>
          chave.startsWith('x-') && typeof valor === 'string')) as Record<string, string>,
        signal: AbortSignal.timeout(10000),
      });
      saida.writeHead(resposta.status, { 'content-type': 'application/json' }).end(await resposta.text());
    } catch {
      saida.writeHead(503).end();
    }
  });

  await new Promise<void>((resolve, reject) => {
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', resolve);
  });
  try {
    const endereco = servidor.address();
    if (!endereco || typeof endereco === 'string') throw new Error('Sem endereço para medir a IA.');
    return await executar({
      url: `http://127.0.0.1:${endereco.port}`,
      cenario: valor => { atual = valor; },
      chamadas: () => chamadas,
    });
  } finally {
    servidor.closeAllConnections();
    await new Promise<void>(resolve => servidor.close(() => resolve()));
  }
}

export async function cronometrar<T>(executar: () => Promise<T>) {
  const inicio = performance.now();
  const resultado = await executar();
  return { resultado, ms: Math.round(performance.now() - inicio) };
}

export function percentil(amostras: number[], p: number) {
  return [...amostras].sort((a, b) => a - b)[Math.ceil(amostras.length * p) - 1];
}
