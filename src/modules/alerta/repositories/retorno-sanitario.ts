import { and, eq, isNull, sql } from 'drizzle-orm';
import { alertas } from 'src/database/schema';
import { NichoAlerta } from '../dto/create-alerta.dto';

export const TIPO_RETORNO_SANITARIO = 'DADOS_SANITARIOS';

export function alertaRetornoPendente(idPropriedade: string) {
  return and(
    eq(alertas.idPropriedade, idPropriedade),
    eq(alertas.tipoEventoOrigem, TIPO_RETORNO_SANITARIO),
    eq(alertas.nicho, NichoAlerta.SANITARIO),
    isNull(alertas.deletedAt),
    sql`${alertas.visto} IS NOT TRUE`,
  );
}
