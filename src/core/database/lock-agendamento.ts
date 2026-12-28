import type { Pool } from 'pg';

export async function executarComLockAgendamento(pool: Pool, chave: string, executar: () => Promise<void>): Promise<boolean> {
  const cliente = await pool.connect();
  let destruirConexao = true;
  try {
    const { rows } = await cliente.query<{ adquirido: boolean }>(
      'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS adquirido', [chave],
    );
    destruirConexao = false;
    if (!rows[0]?.adquirido) return false;

    try {
      await executar();
      return true;
    } finally {
      destruirConexao = true;
      const { rows: liberacao } = await cliente.query<{ liberado: boolean }>(
        'SELECT pg_advisory_unlock(hashtextextended($1, 0)) AS liberado', [chave],
      );
      destruirConexao = !liberacao[0]?.liberado;
    }
  } finally {
    cliente.release(destruirConexao);
  }
}
