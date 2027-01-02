import { sql } from 'drizzle-orm';
import { alertaleitura, alertas } from '../../../database/schema';

// Usa um alias fixo na subconsulta para o Drizzle qualificar apenas a coluna do alerta externo.
const leituraDaConta = sql`FROM ${alertaleitura} AS l
  WHERE l.id_alerta = ${alertas.idAlerta} AND l.id_usuario = buffs_usuario_atual()`;

export const vistoPelaConta = sql<boolean>`coalesce((SELECT l.visto ${leituraDaConta}), false)`;
export const alertaComLeituraDaConta = {
  columns: { visto: false, updatedAt: false } as const,
  extras: {
    visto: vistoPelaConta.as('visto_conta'),
    updatedAt: sql<string | null>`greatest(${alertas.updatedAt}, (SELECT l.atualizado_em ${leituraDaConta}))`.as('atualizado_conta'),
  },
};
