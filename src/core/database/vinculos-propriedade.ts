import { and, eq, exists, isNull, or, type AnyColumn } from 'drizzle-orm';
import { bufalo, ciclolactacao, dadoslactacao, dadosreproducao, dadossanitarios, materialgenetico, medicacoes } from '../../database/schema';
import type { DatabaseService } from './database.service';

type Consulta = Pick<DatabaseService['db'], 'select'>;
type Escopo = string | AnyColumn;

export function animalDaPropriedade(db: Consulta, id: AnyColumn, escopo: Escopo) {
  return or(isNull(id), exists(db.select({ id: bufalo.idBufalo }).from(bufalo)
    .where(and(eq(bufalo.idBufalo, id), eq(bufalo.idPropriedade, escopo)))));
}

export function origemDoMaterialNaPropriedade(db: Consulta) {
  return animalDaPropriedade(db, materialgenetico.idBufaloOrigem, materialgenetico.idPropriedade);
}

export function medicacaoDaPropriedade(db: Consulta, id: AnyColumn, escopo: Escopo) {
  return or(isNull(id), exists(db.select({ id: medicacoes.idMedicacao }).from(medicacoes)
    .where(and(eq(medicacoes.idMedicacao, id), eq(medicacoes.idPropriedade, escopo)))));
}

export function vinculosDaCoberturaNaPropriedade(db: Consulta) {
  const escopo = dadosreproducao.idPropriedade;
  const material = (id: AnyColumn) => or(isNull(id), exists(db.select({ id: materialgenetico.idMaterial }).from(materialgenetico)
    .leftJoin(bufalo, eq(bufalo.idBufalo, materialgenetico.idBufaloOrigem))
    .where(and(eq(materialgenetico.idMaterial, id), eq(materialgenetico.idPropriedade, escopo),
      or(isNull(materialgenetico.idBufaloOrigem), eq(bufalo.idPropriedade, escopo))))));
  return and(animalDaPropriedade(db, dadosreproducao.idBufala, escopo),
    animalDaPropriedade(db, dadosreproducao.idBufalo, escopo),
    material(dadosreproducao.idSemen), material(dadosreproducao.idOvulo));
}

export function vinculosDaOrdenhaNaPropriedade(db: Consulta) {
  return and(animalDaPropriedade(db, dadoslactacao.idBufala, dadoslactacao.idPropriedade),
    or(isNull(dadoslactacao.idCicloLactacao), exists(db.select({ id: ciclolactacao.idCicloLactacao }).from(ciclolactacao)
      .where(and(eq(ciclolactacao.idCicloLactacao, dadoslactacao.idCicloLactacao),
        eq(ciclolactacao.idPropriedade, dadoslactacao.idPropriedade), eq(ciclolactacao.idBufala, dadoslactacao.idBufala))))));
}

export function vinculoSanitarioNaPropriedade(db: Consulta) {
  return or(isNull(dadossanitarios.idMedicao), exists(db.select({ id: medicacoes.idMedicacao }).from(medicacoes)
    .innerJoin(bufalo, eq(bufalo.idPropriedade, medicacoes.idPropriedade))
    .where(and(eq(medicacoes.idMedicacao, dadossanitarios.idMedicao), eq(bufalo.idBufalo, dadossanitarios.idBufalo)))));
}
