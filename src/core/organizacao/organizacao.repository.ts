import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import { organizacao, usuarioorganizacao } from '../../database/schema';

type Transacao = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];

export async function criarOrganizacaoComAdministrador(tx: Transacao, nome: string): Promise<string> {
  const { rows: [nova] } = await tx.execute<{ id: string }>(sql`SELECT buffs_criar_organizacao(${nome}::varchar) AS id`);
  return nova.id;
}

@Injectable()
export class OrganizacaoRepository {
  constructor(private readonly database: DatabaseService) {}

  async listarDoUsuario(idUsuario: string) {
    return this.database.db.select({
      idOrganizacao: organizacao.idOrganizacao,
      nome: organizacao.nome,
      cargo: usuarioorganizacao.cargo,
    }).from(usuarioorganizacao).innerJoin(organizacao, eq(usuarioorganizacao.idOrganizacao, organizacao.idOrganizacao))
      .where(eq(usuarioorganizacao.idUsuario, idUsuario)).orderBy(organizacao.nome, organizacao.idOrganizacao);
  }

  async criar(nome: string) {
    return this.database.db.transaction(async tx => {
      const id = await criarOrganizacaoComAdministrador(tx, nome);
      const [nova] = await tx.select().from(organizacao).where(eq(organizacao.idOrganizacao, id));
      return nova;
    });
  }

  async listarMembros(idOrganizacao: string, solicitante: string) {
    const ator = await this.database.db.query.usuarioorganizacao.findFirst({
      where: and(eq(usuarioorganizacao.idOrganizacao, idOrganizacao), eq(usuarioorganizacao.idUsuario, solicitante)),
      columns: { cargo: true },
    });
    if (ator?.cargo !== 'ADMIN') throw new ForbiddenException('Apenas administradores podem listar membros da organização.');
    return this.database.db.select({
      idUsuario: usuarioorganizacao.idUsuario,
      cargo: usuarioorganizacao.cargo,
    }).from(usuarioorganizacao).where(eq(usuarioorganizacao.idOrganizacao, idOrganizacao));
  }

  async removerMembro(idOrganizacao: string, solicitante: string, membro: string) {
    if (solicitante === membro) throw new ForbiddenException('O administrador não pode remover o próprio vínculo.');
    await this.database.db.transaction(async tx => {
      const chave = (id: string) => and(eq(usuarioorganizacao.idOrganizacao, idOrganizacao), eq(usuarioorganizacao.idUsuario, id));
      const [ator] = await tx.select({ cargo: usuarioorganizacao.cargo }).from(usuarioorganizacao)
        .where(chave(solicitante)).for('update');
      if (ator?.cargo !== 'ADMIN') throw new ForbiddenException('Apenas administradores podem remover membros da organização.');
      const [alvo] = await tx.select({ cargo: usuarioorganizacao.cargo }).from(usuarioorganizacao).where(chave(membro)).for('update');
      if (!alvo) throw new NotFoundException('Vínculo de organização não encontrado.');
      if (alvo.cargo !== 'MEMBRO') throw new ForbiddenException('Não é permitido remover um administrador.');
      await tx.delete(usuarioorganizacao).where(chave(membro));
    });
  }
}
