import { Injectable } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { eq, inArray, sql } from 'drizzle-orm';
import { usuario, endereco } from '../../../database/schema';
import { CreateUsuarioDto, UpdateUsuarioDto } from '../dto';

const usuarioComEnderecoSelect = {
  usuario: {
    idUsuario: usuario.idUsuario,
    authId: usuario.authId,
    nome: usuario.nome,
    telefone: usuario.telefone,
    email: usuario.email,
    cargo: usuario.cargo,
    idEndereco: usuario.idEndereco,
    createdAt: usuario.createdAt,
    updatedAt: usuario.updatedAt,
  },
  endereco: {
    idEndereco: endereco.idEndereco,
    pais: endereco.pais,
    estado: endereco.estado,
    cidade: endereco.cidade,
    bairro: endereco.bairro,
    rua: endereco.rua,
    cep: endereco.cep,
    numero: endereco.numero,
    pontoReferencia: endereco.pontoReferencia,
    createdAt: endereco.createdAt,
    updatedAt: endereco.updatedAt,
  },
};

@Injectable()
export class UsuarioRepositoryDrizzle {
  constructor(private readonly db: DatabaseService) {}

  private montarUsuarioComEndereco(linha: { usuario: any; endereco: any }) {
    const { usuario: usuarioData, endereco: enderecoData } = linha;

    return {
      ...usuarioData,
      endereco: enderecoData?.idEndereco ? enderecoData : null,
    };
  }

  /**
   * Cria um novo usuário (perfil PROPRIETARIO)
   */
  async criar(createUsuarioDto: CreateUsuarioDto, email: string, authId: string) {
    const { rows: [novoUsuario] } = await this.db.db.execute<typeof usuario.$inferSelect>(sql`
      SELECT id_usuario AS "idUsuario", auth_id AS "authId", nome, telefone, email, cargo,
        id_endereco AS "idEndereco", created_at::text AS "createdAt", updated_at::text AS "updatedAt"
      FROM buffs_criar_perfil_proprietario(${authId}::varchar, ${createUsuarioDto.nome}::varchar,
        ${email}::varchar, ${createUsuarioDto.telefone ?? null}::varchar)
    `);
    if (!novoUsuario?.idUsuario) throw new Error('O perfil de proprietário não foi criado.');
    return novoUsuario;
  }

  async resolverIdentidade(authId: string) {
    const { rows: [perfil] } = await this.db.db.execute<{ idUsuario: string; cargo: string | null; nome: string }>(
      sql`SELECT id_usuario AS "idUsuario", cargo, nome FROM buffs_resolver_identidade(${authId}::varchar)`,
    );
    return perfil ?? null;
  }

  /**
   * Busca usuário por email
   */
  async buscarPorEmail(email: string) {
    const resultado = await this.db.db
      .select(usuarioComEnderecoSelect)
      .from(usuario)
      .leftJoin(endereco, eq(usuario.idEndereco, endereco.idEndereco))
      .where(eq(usuario.email, email))
      .limit(1);

    if (!resultado || resultado.length === 0) {
      return null;
    }

    return this.montarUsuarioComEndereco(resultado[0]);
  }

  /**
   * Busca usuário por auth_id (Supabase Auth ID)
   */
  async buscarPorAuthId(authId: string) {
    const resultado = await this.db.db.select().from(usuario).where(eq(usuario.authId, authId)).limit(1);

    if (!resultado || resultado.length === 0) {
      return null;
    }

    return resultado[0];
  }

  /**
   * Busca usuário por ID
   */
  async buscarPorId(idUsuario: string) {
    const resultado = await this.db.db
      .select(usuarioComEnderecoSelect)
      .from(usuario)
      .leftJoin(endereco, eq(usuario.idEndereco, endereco.idEndereco))
      .where(eq(usuario.idUsuario, idUsuario))
      .limit(1);

    if (!resultado || resultado.length === 0) {
      return null;
    }

    return this.montarUsuarioComEndereco(resultado[0]);
  }

  async existePorEmailOuAuthId(email: string | null, authId: string | null) {
    const { rows: [resultado] } = await this.db.db.execute<{ existe: boolean }>(
      sql`SELECT buffs_existe_perfil(${email}::varchar, ${authId}::varchar) AS existe`,
    );
    return resultado.existe;
  }

  existePorEmail(email: string) {
    return this.existePorEmailOuAuthId(email, null);
  }

  /**
   * Lista todos os usuários
   */
  async listarTodos() {
    const resultado = await this.db.db.select(usuarioComEnderecoSelect).from(usuario).leftJoin(endereco, eq(usuario.idEndereco, endereco.idEndereco));

    return resultado.map((linha) => this.montarUsuarioComEndereco(linha));
  }

  /**
   * Lista usuários por um conjunto de IDs
   */
  async listarPorIds(idsUsuarios: string[]) {
    if (idsUsuarios.length === 0) {
      return [];
    }

    const resultado = await this.db.db
      .select(usuarioComEnderecoSelect)
      .from(usuario)
      .leftJoin(endereco, eq(usuario.idEndereco, endereco.idEndereco))
      .where(inArray(usuario.idUsuario, idsUsuarios));

    return resultado.map((linha) => this.montarUsuarioComEndereco(linha));
  }

  /**
   * Atualiza um usuário
   */
  async atualizar(idUsuario: string, updateUsuarioDto: UpdateUsuarioDto) {
    const data: Record<string, any> = {
      updatedAt: sql`now()`,
    };

    if (updateUsuarioDto.nome !== undefined) {
      data.nome = updateUsuarioDto.nome;
    }
    if (updateUsuarioDto.telefone !== undefined) {
      data.telefone = updateUsuarioDto.telefone;
    }
    if (updateUsuarioDto.idEndereco !== undefined) {
      data.idEndereco = updateUsuarioDto.idEndereco;
    }

    const [usuarioAtualizado] = await this.db.db.update(usuario).set(data).where(eq(usuario.idUsuario, idUsuario)).returning();

    return usuarioAtualizado;
  }

  /**
   * Remove um usuário
   */
  async remover(idUsuario: string) {
    const resultado = await this.db.db.delete(usuario).where(eq(usuario.idUsuario, idUsuario)).returning({ id_usuario: usuario.idUsuario });

    return resultado.length > 0;
  }

}
