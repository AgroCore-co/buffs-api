import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import { auditoriaorganizacao, organizacao, usuarioorganizacao } from '../../database/schema';
import type { Cargo, CargoFuncionario } from '../../modules/usuario/enums/cargo.enum';

type Transacao = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
type PropriedadeConvidada = { idPropriedade: string; cargo: CargoFuncionario };
type ConviteEmitido = { idConvite: string; idOrganizacao: string; expiraEm: string };
type ConviteAdministrado = ConviteEmitido & {
  idUsuario: string;
  criadoPor: string;
  criadoEm: string;
  aceitoEm: string | null;
  canceladoEm: string | null;
  canceladoPor: string | null;
  estado: 'PENDENTE' | 'ACEITO' | 'EXPIRADO' | 'CANCELADO';
  propriedades: Array<PropriedadeConvidada & { nome: string }>;
};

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

  async emitirConvite(idUsuario: string, propriedades: PropriedadeConvidada[]) {
    const ids = propriedades.map(item => sql`${item.idPropriedade}::uuid`);
    const cargos = propriedades.map(item => sql`${item.cargo}::varchar`);
    try {
      const { rows: [convite] } = await this.database.db.execute<ConviteEmitido>(sql`
        SELECT id_convite AS "idConvite", id_organizacao AS "idOrganizacao", expira_em AS "expiraEm"
        FROM buffs_emitir_convite(${idUsuario}::uuid, ARRAY[${sql.join(ids, sql`, `)}]::uuid[],
          ARRAY[${sql.join(cargos, sql`, `)}]::varchar[])
      `);
      return convite;
    } catch (erro) {
      this.tratarErroConvite(erro);
    }
  }

  async listarConvites() {
    const { rows } = await this.database.db.execute<ConviteEmitido & {
      nomeOrganizacao: string;
      propriedades: Array<PropriedadeConvidada & { nome: string }>;
    }>(sql`
      SELECT id_convite AS "idConvite", id_organizacao AS "idOrganizacao", nome_organizacao AS "nomeOrganizacao",
        expira_em AS "expiraEm", propriedades FROM buffs_listar_convites()
    `);
    return rows;
  }

  async aceitarConvite(idConvite: string) {
    try {
      const { rows: [vinculo] } = await this.database.db.execute<{ idOrganizacao: string }>(sql`
        SELECT buffs_aceitar_convite(${idConvite}::uuid) AS "idOrganizacao"
      `);
      return vinculo;
    } catch (erro) {
      this.tratarErroConvite(erro);
    }
  }

  async listarConvitesEmitidos() {
    try {
      const { rows } = await this.database.db.execute<ConviteAdministrado>(sql`
        SELECT id_convite AS "idConvite", id_organizacao AS "idOrganizacao", id_usuario AS "idUsuario",
          criado_por AS "criadoPor", criado_em AS "criadoEm", expira_em AS "expiraEm", aceito_em AS "aceitoEm",
          cancelado_em AS "canceladoEm", cancelado_por AS "canceladoPor", estado, propriedades
        FROM buffs_listar_convites_emitidos()
      `);
      return rows;
    } catch (erro) {
      this.tratarErroConvite(erro);
    }
  }

  async cancelarConvite(idConvite: string): Promise<void> {
    try {
      await this.database.db.execute(sql`SELECT buffs_cancelar_convite(${idConvite}::uuid)`);
    } catch (erro) {
      this.tratarErroConvite(erro);
    }
  }

  private tratarErroConvite(erro: unknown): never {
    const falha = erro as { cause?: { code?: string }; code?: string } | null;
    switch (falha?.cause?.code ?? falha?.code) {
      case '22023': throw new BadRequestException('Destinatário, propriedades ou cargos inválidos.');
      case '42501': throw new ForbiddenException('Sem permissão para este convite ou para as propriedades informadas.');
      case 'P0002': throw new NotFoundException('Conta ou convite não encontrado.');
      case 'P0409': throw new ConflictException('O convite já foi encerrado ou a conta já tem vínculo ou convite pendente.');
      case 'P0410': throw new GoneException('Convite expirado.');
      default: throw erro;
    }
  }

  async listarMembros() {
    try {
      const { rows } = await this.database.db.execute<{
        idUsuario: string;
        cargo: typeof usuarioorganizacao.$inferSelect.cargo;
        propriedades: Array<{ idPropriedade: string; nome: string; cargo: Cargo }>;
      }>(sql`
        SELECT id_usuario AS "idUsuario", cargo, propriedades FROM buffs_listar_membros_propriedades()
      `);
      return rows;
    } catch (erro) {
      const falha = erro as { cause?: { code?: string }; code?: string } | null;
      if ((falha?.cause?.code ?? falha?.code) === '42501') {
        throw new ForbiddenException('Apenas administradores podem listar membros da organização.');
      }
      throw erro;
    }
  }

  async listarAuditoria(idOrganizacao: string, limite: number, deslocamento: number) {
    const { rows: [vinculo] } = await this.database.db.execute<{ cargo: string | null }>(
      sql`SELECT buffs_cargo_organizacao(${idOrganizacao}::uuid) AS cargo`,
    );
    if (vinculo.cargo !== 'ADMIN') {
      throw new ForbiddenException('Apenas administradores podem consultar a auditoria da organização.');
    }
    return this.database.db.select().from(auditoriaorganizacao)
      .where(eq(auditoriaorganizacao.idOrganizacao, idOrganizacao))
      .orderBy(desc(auditoriaorganizacao.ocorridoEm), desc(auditoriaorganizacao.idEvento))
      .offset(deslocamento).limit(limite);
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
