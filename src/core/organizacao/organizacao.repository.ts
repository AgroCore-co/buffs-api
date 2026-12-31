import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, exists, getTableColumns, gte, lte, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import { auditoriaorganizacao, auditoriapropriedade, organizacao, usuarioorganizacao } from '../../database/schema';
import type { Cargo, CargoFuncionario } from '../../modules/usuario/enums/cargo.enum';
import { calculatePaginationParams } from '../utils/pagination.utils';

type Transacao = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];
type PropriedadeConvidada = { idPropriedade: string; cargo: CargoFuncionario };
type ConviteEmitido = { idConvite: string; idOrganizacao: string; expiraEm: string };
export const ESTADOS_CONVITE = ['PENDENTE', 'ACEITO', 'EXPIRADO', 'CANCELADO'] as const;
type EstadoConvite = (typeof ESTADOS_CONVITE)[number];

export type ConsultaConvitesEmitidos = {
  estado?: EstadoConvite;
  idUsuario?: string;
  de?: string;
  ate?: string;
  cursor?: string;
  limit?: number;
};

export const CARGOS_ORGANIZACAO = ['ADMIN', 'MEMBRO'] as const;
export type CargoOrganizacao = (typeof CARGOS_ORGANIZACAO)[number];

export type ConsultaMembros = {
  idPropriedade?: string;
  cargoOrganizacao?: CargoOrganizacao;
  cargoPropriedade?: Cargo;
  cursor?: string;
  limit?: number;
};

type ConviteAdministrado = ConviteEmitido & {
  idUsuario: string;
  criadoPor: string;
  criadoEm: string;
  aceitoEm: string | null;
  canceladoEm: string | null;
  canceladoPor: string | null;
  estado: EstadoConvite;
  propriedades: Array<PropriedadeConvidada & { nome: string }>;
};

function limitesPeriodo(de?: string, ate?: string) {
  return {
    inicio: de?.length === 10 ? `${de}T00:00:00Z` : de,
    fim: ate?.length === 10 ? `${ate}T23:59:59.999999Z` : ate,
  };
}
type ConsultaAuditoria = {
  page?: number;
  limit?: number;
  de?: string;
  ate?: string;
  tipo?: typeof auditoriaorganizacao.$inferSelect.tipo;
  idUsuario?: string;
  idPropriedade?: string;
  cursor?: string;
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

  async listarConvitesEmitidos(consulta: ConsultaConvitesEmitidos = {}) {
    const { estado, idUsuario, de, ate, cursor, limit } = consulta;
    const paginar = [estado, idUsuario, de, ate, cursor, limit].some(valor => valor !== undefined);
    const tamanho = limit ?? 50;
    const { inicio, fim } = limitesPeriodo(de, ate);
    const anterior = cursor === 'inicio' ? null : cursor ?? null;
    const origem = paginar ? sql`buffs_paginar_convites_emitidos(${estado ?? null}::text, ${idUsuario ?? null}::uuid,
      ${inicio ?? null}::timestamptz, ${fim ?? null}::timestamptz, ${anterior}::uuid, ${tamanho + 1}::integer)`
      : sql`buffs_listar_convites_emitidos()`;
    try {
      const { rows } = await this.database.db.execute<ConviteAdministrado>(sql`
        SELECT id_convite AS "idConvite", id_organizacao AS "idOrganizacao", id_usuario AS "idUsuario",
          criado_por AS "criadoPor", criado_em AS "criadoEm", expira_em AS "expiraEm", aceito_em AS "aceitoEm",
          cancelado_em AS "canceladoEm", cancelado_por AS "canceladoPor", estado, propriedades
        FROM ${origem} ${paginar ? sql`ORDER BY criado_em DESC, id_convite` : sql.empty()}
      `);
      if (!paginar) return rows;
      const data = rows.slice(0, tamanho);
      return { data, proximoCursor: rows.length > tamanho ? data[tamanho - 1].idConvite : null };
    } catch (erro) {
      const falha = erro as { cause?: { code?: string }; code?: string } | null;
      const codigo = falha?.cause?.code ?? falha?.code;
      if (codigo === 'P0400') throw new BadRequestException('Cursor inválido para esta consulta.');
      if (codigo === '22023') throw new BadRequestException('Filtros ou limite inválidos para esta consulta.');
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

  async listarMembros(consulta: ConsultaMembros = {}) {
    const { idPropriedade, cargoOrganizacao, cargoPropriedade, cursor, limit } = consulta;
    const paginar = [idPropriedade, cargoOrganizacao, cargoPropriedade, cursor, limit].some(valor => valor !== undefined);
    const tamanho = limit ?? 50;
    const anterior = cursor === 'inicio' ? null : cursor ?? null;
    const origem = paginar ? sql`buffs_paginar_membros_propriedades(${idPropriedade ?? null}::uuid,
      ${cargoOrganizacao ?? null}::varchar, ${cargoPropriedade ?? null}::varchar, ${anterior}::uuid, ${tamanho + 1}::integer)`
      : sql`buffs_listar_membros_propriedades()`;
    try {
      const { rows } = await this.database.db.execute<{
        idUsuario: string;
        cargo: typeof usuarioorganizacao.$inferSelect.cargo;
        propriedades: Array<{ idPropriedade: string; nome: string; cargo: Cargo }>;
      }>(sql`
        SELECT id_usuario AS "idUsuario", cargo, propriedades
        FROM ${origem} ${paginar ? sql`ORDER BY id_usuario` : sql.empty()}
      `);
      if (!paginar) return rows;
      const data = rows.slice(0, tamanho);
      return { data, proximoCursor: rows.length > tamanho ? data[tamanho - 1].idUsuario : null };
    } catch (erro) {
      const falha = erro as { cause?: { code?: string }; code?: string } | null;
      switch (falha?.cause?.code ?? falha?.code) {
        case '42501': throw new ForbiddenException('Apenas administradores podem listar membros da organização.');
        case 'P0400': throw new BadRequestException('Cursor inválido para esta consulta.');
        case '22023': throw new BadRequestException('Filtros ou limite inválidos para esta consulta.');
        default: throw erro;
      }
    }
  }

  async listarAuditoria(idOrganizacao: string, consulta: ConsultaAuditoria) {
    const { page, limit = 10, de, ate, tipo, idUsuario, idPropriedade, cursor } = consulta;
    if (page !== undefined && cursor !== undefined) {
      throw new BadRequestException('Informe page ou cursor.');
    }
    const { inicio, fim } = limitesPeriodo(de, ate);
    const periodoValido = inicio && fim ? sql`${inicio}::timestamptz <= ${fim}::timestamptz` : sql`true`;
    const { rows: [vinculo] } = await this.database.db.execute<{ cargo: string | null; periodoValido: boolean }>(sql`
      SELECT buffs_cargo_organizacao(${idOrganizacao}::uuid) AS cargo, ${periodoValido} AS "periodoValido"
    `);
    if (vinculo.cargo !== 'ADMIN') {
      throw new ForbiddenException('Apenas administradores podem consultar a auditoria da organização.');
    }
    if (!vinculo.periodoValido) throw new BadRequestException('O início do período deve ser anterior ou igual ao fim.');

    const eventos = auditoriaorganizacao;
    const propriedades = auditoriapropriedade;
    const db = this.database.db;
    const filtro = and(
      eq(eventos.idOrganizacao, idOrganizacao),
      inicio ? gte(eventos.ocorridoEm, inicio) : undefined,
      fim ? lte(eventos.ocorridoEm, fim) : undefined,
      tipo ? eq(eventos.tipo, tipo) : undefined,
      idUsuario ? eq(eventos.idUsuario, idUsuario) : undefined,
    );
    const escopoPropriedade = idPropriedade ? and(
      eq(propriedades.idOrganizacao, idOrganizacao),
      eq(propriedades.idPropriedade, idPropriedade),
      inicio ? gte(propriedades.ocorridoEm, inicio) : undefined,
      fim ? lte(propriedades.ocorridoEm, fim) : undefined,
    ) : undefined;
    const eventoDaPropriedade = and(
      eq(propriedades.idEvento, eventos.idEvento),
      eq(propriedades.idOrganizacao, eventos.idOrganizacao),
      eq(propriedades.ocorridoEm, eventos.ocorridoEm),
    );

    // O cursor é o ID do evento e o PostgreSQL conserva os microssegundos da data.
    let anterior: { instante: string } | undefined;
    if (cursor !== undefined && cursor !== 'inicio') {
      [anterior] = await db.select({ instante: sql<string>`${eventos.ocorridoEm}::text` }).from(eventos)
        .where(and(filtro, eq(eventos.idEvento, cursor), escopoPropriedade
          ? exists(db.select({ id: propriedades.idEvento }).from(propriedades)
            .where(and(escopoPropriedade, eventoDaPropriedade)))
          : undefined));
      if (!anterior) throw new BadRequestException('Cursor inválido para esta consulta.');
    }

    const origem = escopoPropriedade ? propriedades : eventos;
    const limiteCursor = anterior
      ? sql`(${origem.ocorridoEm}, ${origem.idEvento}) < (${anterior.instante}::timestamptz, ${cursor}::uuid)`
      : undefined;
    const listagem = escopoPropriedade
      ? db.select(getTableColumns(eventos)).from(propriedades).innerJoin(eventos, eventoDaPropriedade!)
        .where(and(filtro, escopoPropriedade, limiteCursor))
        .orderBy(desc(propriedades.ocorridoEm), desc(propriedades.idEvento))
      : db.select().from(eventos).where(and(filtro, limiteCursor))
        .orderBy(desc(eventos.ocorridoEm), desc(eventos.idEvento));
    if (cursor === undefined) {
      return listagem.offset(calculatePaginationParams(page ?? 1, limit).offset).limit(limit);
    }
    const linhas = await listagem.limit(limit + 1);
    const eventosDaPagina = linhas.slice(0, limit);
    return { data: eventosDaPagina, proximoCursor: linhas.length > limit ? eventosDaPagina[limit - 1].idEvento : null };
  }

  async alterarCargoMembro(membro: string, cargo: CargoOrganizacao): Promise<void> {
    try {
      await this.database.db.execute(sql`SELECT buffs_alterar_cargo_organizacao(${membro}::uuid, ${cargo}::varchar)`);
    } catch (erro) {
      this.tratarErroAdministracaoMembro(erro);
    }
  }

  async removerMembro(membro: string): Promise<void> {
    try {
      await this.database.db.execute(sql`SELECT buffs_remover_membro_organizacao(${membro}::uuid)`);
    } catch (erro) {
      this.tratarErroAdministracaoMembro(erro);
    }
  }

  async sairDaOrganizacao(): Promise<void> {
    try {
      await this.database.db.execute(sql`SELECT buffs_sair_organizacao()`);
    } catch (erro) {
      this.tratarErroAdministracaoMembro(erro);
    }
  }

  private tratarErroAdministracaoMembro(erro: unknown): never {
    const falha = erro as { cause?: { code?: string }; code?: string } | null;
    switch (falha?.cause?.code ?? falha?.code) {
      case '42501': throw new ForbiddenException('Sem permissão para alterar este vínculo.');
      case 'P0002': throw new NotFoundException('Vínculo de organização não encontrado.');
      case '22023': throw new BadRequestException('Cargo de organização inválido.');
      case 'P0409': throw new ConflictException('A organização deve manter ao menos um administrador.');
      case 'P0412': throw new ConflictException('A conta ainda é titular de propriedade nesta organização.');
      case '40001': throw new ConflictException('O vínculo mudou durante a operação. Consulte os cargos e tente novamente.');
      default: throw erro;
    }
  }
}
