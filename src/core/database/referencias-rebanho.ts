import { and, eq, inArray } from 'drizzle-orm';
import { bufalo, grupo, materialgenetico } from '../../database/schema';
import type { DatabaseService } from './database.service';
import { origemDoMaterialNaPropriedade } from './vinculos-propriedade';

type Vinculos = Pick<typeof bufalo.$inferSelect, 'idGrupo' | 'idPai' | 'idMae' | 'idPaiSemen' | 'idMaeOvulo'>;

export async function limitarReferenciasRebanho<T extends Record<string, unknown>>(db: Pick<DatabaseService['db'], 'select'>, animais: (T & Partial<Vinculos>)[], propriedade: string): Promise<T[]> {
  const coletar = (campos: (keyof Vinculos)[]) =>
    [...new Set(animais.flatMap(animal => campos.map(campo => animal[campo])).filter((id): id is string => Boolean(id)))];
  const grupos = coletar(['idGrupo']);
  const pais = coletar(['idPai', 'idMae']);
  const materiais = coletar(['idPaiSemen', 'idMaeOvulo']);
  const [gruposLocais, paisLocais, materiaisLocais] = await Promise.all([
    grupos.length ? db.select({ id: grupo.idGrupo }).from(grupo)
      .where(and(eq(grupo.idPropriedade, propriedade), inArray(grupo.idGrupo, grupos))) : [],
    pais.length ? db.select({ id: bufalo.idBufalo }).from(bufalo)
      .where(and(eq(bufalo.idPropriedade, propriedade), inArray(bufalo.idBufalo, pais))) : [],
    materiais.length ? db.select({ id: materialgenetico.idMaterial }).from(materialgenetico)
      .where(and(eq(materialgenetico.idPropriedade, propriedade), inArray(materialgenetico.idMaterial, materiais),
        origemDoMaterialNaPropriedade(db))) : [],
  ]);
  const idsGrupo = new Set(gruposLocais.map(item => item.id));
  const idsPais = new Set(paisLocais.map(item => item.id));
  const idsMateriais = new Set(materiaisLocais.map(item => item.id));
  const visivel = (id: string | null | undefined, ids: Set<string>) => id && ids.has(id) ? id : null;
  return animais.map(animal => ({
    ...animal,
    idGrupo: visivel(animal.idGrupo, idsGrupo),
    idPai: visivel(animal.idPai, idsPais),
    idMae: visivel(animal.idMae, idsPais),
    idPaiSemen: visivel(animal.idPaiSemen, idsMateriais),
    idMaeOvulo: visivel(animal.idMaeOvulo, idsMateriais),
  }));
}
