import {
  Injectable,
  NotFoundException,
  ConflictException,
  InternalServerErrorException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseService } from 'src/core/supabase/supabase.service';
import { AuthHelperService } from 'src/core/services/auth-helper.service';
import { CreateUsuarioDto } from '../dto/create-usuario.dto';
import { UpdateUsuarioDto } from '../dto/update-usuario.dto';
import { Cargo } from '../enums/cargo.enum';
import { LoggerService } from 'src/core/logger/logger.service';
import { UsuarioRepositoryDrizzle, UsuarioPropriedadeRepositoryDrizzle, PropriedadeRepositoryHelper } from '../repositories';
import { AuthFacadeService } from '../../auth/auth-facade.service';

@Injectable()
export class UsuarioService {
  private readonly adminSupabase: SupabaseClient;

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly logger: LoggerService,
    private readonly authHelper: AuthHelperService,
    private readonly authFacade: AuthFacadeService,
    private readonly usuarioRepository: UsuarioRepositoryDrizzle,
    private readonly usuarioPropriedadeRepository: UsuarioPropriedadeRepositoryDrizzle,
    private readonly propriedadeRepository: PropriedadeRepositoryHelper,
  ) {
    this.adminSupabase = this.supabaseService.getAdminClient();
  }

  private async validarEscopoUsuario(idAlvo: string, solicitante: { id_usuario?: string; cargo?: Cargo }, escrita = false, exclusao = false) {
    if (!solicitante?.id_usuario || ![Cargo.PROPRIETARIO, Cargo.GERENTE].includes(solicitante.cargo as Cargo)) {
      throw new ForbiddenException('Solicitante inválido.');
    }
    const usuario = await this.usuarioRepository.buscarPorId(idAlvo);
    if (!usuario) throw new NotFoundException('Usuário não encontrado.');
    if (solicitante.id_usuario === idAlvo) {
      if (exclusao) throw new ForbiddenException('Não é permitido excluir a própria conta por este endpoint.');
      return usuario;
    }
    const propriedadesSolicitante = exclusao
      ? await this.propriedadeRepository.listarPorDono(solicitante.id_usuario)
      : await this.authHelper.getUserPropriedades(solicitante.id_usuario);
    const [vinculos, propriedadesDoAlvo] = await Promise.all([
      this.usuarioPropriedadeRepository.listarPropriedadesPorUsuario(idAlvo),
      this.propriedadeRepository.listarPorDono(idAlvo),
    ]);
    const propriedadesAlvo = Array.from(new Set([...vinculos, ...propriedadesDoAlvo]));
    if (!propriedadesAlvo.some((id) => propriedadesSolicitante.includes(id))) {
      throw new NotFoundException('Usuário não encontrado.');
    }
    if (escrita && (usuario.cargo === Cargo.PROPRIETARIO || propriedadesDoAlvo.length > 0 || propriedadesAlvo.some((id) => !propriedadesSolicitante.includes(id)))) {
      throw new ForbiddenException('A conta possui vínculos fora do escopo permitido para esta operação.');
    }
    return usuario;
  }

  /**
   * Cria um novo perfil de usuário PROPRIETARIO.
   * @param createUsuarioDto Dados para o novo perfil.
   * @param email Email extraído do JWT.
   * @param authId O auth_id (UUID) do Supabase extraído do JWT.
   * @returns O perfil do usuário recém-criado.
   */
  async create(createUsuarioDto: CreateUsuarioDto, email: string, authId: string) {
    this.logger.log(`[UsuarioService] create chamado`, { email, authId });

    const existingProfile = await this.usuarioRepository.existePorEmailOuAuthId(email, authId);

    if (existingProfile) {
      this.logger.warn(`[UsuarioService] Tentativa de criar perfil duplicado`, { email });
      throw new ConflictException('Este usuário já possui um perfil cadastrado.');
    }

    const novoUsuario = await this.usuarioRepository.criar(createUsuarioDto, email, authId);

    return {
      id_usuario: novoUsuario.idUsuario,
      auth_id: novoUsuario.authId,
      nome: novoUsuario.nome,
      email: novoUsuario.email,
      telefone: novoUsuario.telefone,
      cargo: novoUsuario.cargo,
      id_endereco: novoUsuario.idEndereco,
      created_at: novoUsuario.createdAt,
      updated_at: novoUsuario.updatedAt,
    };
  }

  /**
   * Retorna uma lista de todos os usuários.
   */
  async findAll(solicitante: { id_usuario?: string; cargo?: Cargo }) {
    this.logger.log(`[UsuarioService] findAll chamado`, {
      solicitante: solicitante?.id_usuario,
      cargo: solicitante?.cargo,
    });

    if (!solicitante?.id_usuario || !solicitante?.cargo) {
      throw new ForbiddenException('Solicitante inválido.');
    }

    if (solicitante.cargo !== Cargo.PROPRIETARIO && solicitante.cargo !== Cargo.GERENTE) {
      throw new ForbiddenException('Apenas PROPRIETARIO ou GERENTE podem listar usuários.');
    }

    const propriedadesSolicitante = await this.authHelper.getUserPropriedades(solicitante.id_usuario);
    const usuariosVinculados = await this.usuarioPropriedadeRepository.listarUsuariosPorPropriedades(propriedadesSolicitante);
    const donosDasPropriedades = await this.propriedadeRepository.listarDonosPorPropriedades(propriedadesSolicitante);

    const idsUsuariosEscopo = Array.from(
      new Set([solicitante.id_usuario, ...donosDasPropriedades, ...usuariosVinculados.map((usuarioVinculado) => usuarioVinculado.idUsuario)]),
    );

    const usuarios = await this.usuarioRepository.listarPorIds(idsUsuariosEscopo);

    return usuarios.map((usuario) => ({
      id_usuario: usuario.idUsuario,
      auth_id: usuario.authId,
      nome: usuario.nome,
      email: usuario.email,
      telefone: usuario.telefone,
      cargo: usuario.cargo,
      id_endereco: usuario.idEndereco,
      created_at: usuario.createdAt,
      updated_at: usuario.updatedAt,
      endereco: usuario.endereco
        ? {
            id_endereco: usuario.endereco.idEndereco,
            estado: usuario.endereco.estado,
            cidade: usuario.endereco.cidade,
            bairro: usuario.endereco.bairro,
            rua: usuario.endereco.rua,
            numero: usuario.endereco.numero,
            cep: usuario.endereco.cep,
            ponto_referencia: usuario.endereco.pontoReferencia,
          }
        : null,
    }));
  }

  /**
   * Encontra um perfil de usuário usando seu email.
   * @param email O email do usuário.
   */
  async findOneByEmail(email: string) {
    this.logger.log(`[UsuarioService] findOneByEmail chamado`, { email });

    const usuario = await this.usuarioRepository.buscarPorEmail(email);

    if (!usuario) {
      throw new NotFoundException(`Nenhum perfil de usuário encontrado para o email: ${email}`);
    }

    return {
      id_usuario: usuario.idUsuario,
      auth_id: usuario.authId,
      nome: usuario.nome,
      email: usuario.email,
      telefone: usuario.telefone,
      cargo: usuario.cargo,
      id_endereco: usuario.idEndereco,
      created_at: usuario.createdAt,
      updated_at: usuario.updatedAt,
      endereco: usuario.endereco
        ? {
            id_endereco: usuario.endereco.idEndereco,
            estado: usuario.endereco.estado,
            cidade: usuario.endereco.cidade,
            bairro: usuario.endereco.bairro,
            rua: usuario.endereco.rua,
            numero: usuario.endereco.numero,
            cep: usuario.endereco.cep,
            ponto_referencia: usuario.endereco.pontoReferencia,
          }
        : null,
    };
  }

  /**
   * Encontra um usuário pela sua chave primária (id_usuario UUID).
   * @param id O ID UUID do usuário.
   */
  async findOne(id: string, solicitante: { id_usuario?: string; cargo?: Cargo }) {
    this.logger.log(`[UsuarioService] findOne chamado`, { id });

    const usuario = await this.validarEscopoUsuario(id, solicitante);

    if (!usuario) {
      throw new NotFoundException(`Usuário com ID ${id} não encontrado.`);
    }

    return {
      id_usuario: usuario.idUsuario,
      auth_id: usuario.authId,
      nome: usuario.nome,
      email: usuario.email,
      telefone: usuario.telefone,
      cargo: usuario.cargo,
      id_endereco: usuario.idEndereco,
      created_at: usuario.createdAt,
      updated_at: usuario.updatedAt,
      endereco: usuario.endereco
        ? {
            id_endereco: usuario.endereco.idEndereco,
            estado: usuario.endereco.estado,
            cidade: usuario.endereco.cidade,
            bairro: usuario.endereco.bairro,
            rua: usuario.endereco.rua,
            numero: usuario.endereco.numero,
            cep: usuario.endereco.cep,
            ponto_referencia: usuario.endereco.pontoReferencia,
          }
        : null,
    };
  }

  /**
   * Atualiza os dados de um usuário.
   * @param id O ID UUID do usuário.
   * @param updateUsuarioDto Os dados a serem atualizados.
   */
  async update(id: string, updateUsuarioDto: UpdateUsuarioDto, solicitante: { id_usuario?: string; cargo?: Cargo }) {
    this.logger.log(`[UsuarioService] update chamado`, { id, updateUsuarioDto });

    await this.validarEscopoUsuario(id, solicitante, true);

    const usuarioAtualizado = await this.usuarioRepository.atualizar(id, updateUsuarioDto);

    if (!usuarioAtualizado) {
      throw new NotFoundException(`Usuário com ID ${id} não encontrado para atualização.`);
    }

    return {
      id_usuario: usuarioAtualizado.idUsuario,
      auth_id: usuarioAtualizado.authId,
      nome: usuarioAtualizado.nome,
      email: usuarioAtualizado.email,
      telefone: usuarioAtualizado.telefone,
      cargo: usuarioAtualizado.cargo,
      id_endereco: usuarioAtualizado.idEndereco,
      created_at: usuarioAtualizado.createdAt,
      updated_at: usuarioAtualizado.updatedAt,
    };
  }

  /**
   * Remove um usuário.
   * @param id O ID UUID do usuário.
   */
  async remove(id: string, solicitante: { id_usuario?: string; cargo?: Cargo }) {
    this.logger.log(`[UsuarioService] remove chamado`, { id });

    if (solicitante?.cargo !== Cargo.PROPRIETARIO) throw new ForbiddenException('Apenas proprietário pode excluir usuários.');
    const usuario = await this.validarEscopoUsuario(id, solicitante, true, true);
    if (!usuario) {
      throw new NotFoundException(`Usuário com ID ${id} não encontrado para remoção.`);
    }

    await this.usuarioPropriedadeRepository.desvincularTodasDoUsuario(id);
    await this.authHelper.invalidarCachePropriedades(id);

    const removido = await this.usuarioRepository.remover(id);

    if (!removido) {
      throw new NotFoundException(`Usuário com ID ${id} não encontrado para remoção.`);
    }

    const authId = usuario.authId;
    if (authId) {
      const { error: authDeleteError } = await this.adminSupabase.auth.admin.deleteUser(authId);
      if (authDeleteError) {
        this.logger.logError(authDeleteError, {
          module: 'UsuarioService',
          method: 'remove',
          context: 'delete_auth_user',
          idUsuario: id,
          authId,
        });
        throw new InternalServerErrorException('Usuário removido localmente, mas não foi possível remover a conta de autenticação.');
      }
    }

    return { message: `Usuário com ID ${id} deletado com sucesso.` };
  }

  /**
   * Busca todas as propriedades onde o usuário é o dono.
   * Delegado ao AuthHelperService para evitar duplicação.
   * @param userId ID UUID do usuário proprietário.
   */
  async getUserPropriedades(userId: string): Promise<string[]> {
    return this.authHelper.getUserPropriedades(userId);
  }

  /**
   * Método legado de criação de funcionário.
   * Mantido por compatibilidade, delega para o fluxo oficial da AuthFacade.
   */
  async createFuncionario(
    dto: {
      nome: string;
      email: string;
      password: string;
      telefone?: string;
      cargo: Cargo;
      id_endereco?: string;
      id_propriedade?: string;
    },
    solicitante: { id_usuario?: string; cargo?: Cargo },
  ) {
    this.logger.log('[UsuarioService] createFuncionario chamado', {
      dtoEmail: dto.email,
      solicitante: solicitante?.id_usuario,
    });

    if (!solicitante?.id_usuario) {
      throw new ForbiddenException('Solicitante inválido.');
    }

    if (solicitante.cargo !== Cargo.PROPRIETARIO && solicitante.cargo !== Cargo.GERENTE) {
      throw new ForbiddenException('Apenas PROPRIETARIO ou GERENTE podem criar funcionários.');
    }

    if (dto.cargo === Cargo.PROPRIETARIO) {
      throw new ForbiddenException('Não é permitido criar usuário com cargo PROPRIETARIO por este endpoint.');
    }

    const solicitanteUsuario = await this.usuarioRepository.buscarPorId(solicitante.id_usuario);
    if (!solicitanteUsuario?.authId) {
      throw new ForbiddenException('Não foi possível resolver o usuário autenticado para criação de funcionário.');
    }

    return this.authFacade.registerFuncionario(
      {
        nome: dto.nome,
        email: dto.email,
        password: dto.password,
        telefone: dto.telefone,
        cargo: dto.cargo as Cargo.GERENTE | Cargo.FUNCIONARIO | Cargo.VETERINARIO,
        idEndereco: dto.id_endereco,
        idPropriedade: dto.id_propriedade,
      },
      solicitanteUsuario.authId,
    );
  }

  /**
   * Atualiza o cargo de um funcionário
   * ⚠️ Não permite mudança para/de PROPRIETARIO (regra de negócio)
   *
   * @param userId ID do usuário a ser atualizado
   * @param novoCargo Novo cargo (GERENTE, FUNCIONARIO ou VETERINARIO)
   * @param solicitante Usuário que está fazendo a requisição (deve ser PROPRIETARIO ou GERENTE)
   */
  async updateCargo(userId: string, novoCargo: Cargo, solicitante: { id_usuario?: string; cargo?: Cargo }) {
    this.logger.log('[UsuarioService] updateCargo chamado', {
      userId,
      novoCargo,
      solicitante: solicitante?.id_usuario,
    });

    // Validação de permissão
    if (!solicitante?.id_usuario || !solicitante?.cargo) {
      throw new ForbiddenException('Solicitante inválido.');
    }

    if (solicitante.cargo !== Cargo.PROPRIETARIO && solicitante.cargo !== Cargo.GERENTE) {
      throw new ForbiddenException('Apenas PROPRIETARIO ou GERENTE podem alterar cargos.');
    }

    // Validação de cargo permitido
    const cargosPermitidos = [Cargo.GERENTE, Cargo.FUNCIONARIO, Cargo.VETERINARIO];
    if (!cargosPermitidos.includes(novoCargo)) {
      throw new BadRequestException('Cargo deve ser GERENTE, FUNCIONARIO ou VETERINARIO.');
    }

    // Busca o usuário a ser atualizado
    const usuario = await this.usuarioRepository.buscarPorId(userId);
    if (!usuario) {
      throw new NotFoundException(`Usuário com ID ${userId} não encontrado.`);
    }

    // Não permite alterar cargo de PROPRIETARIO
    if (usuario.cargo === Cargo.PROPRIETARIO) {
      throw new ForbiddenException('Não é permitido alterar o cargo de um PROPRIETARIO.');
    }

    await this.validarEscopoUsuario(userId, solicitante, true);

    // Se já tem o mesmo cargo, não faz nada
    if (usuario.cargo === novoCargo) {
      this.logger.log('[UsuarioService] Usuário já possui este cargo', { userId, cargo: novoCargo });
      return {
        id_usuario: usuario.idUsuario,
        cargo: usuario.cargo,
        message: 'Usuário já possui este cargo.',
      };
    }

    // Atualiza o cargo
    const atualizado = await this.usuarioRepository.atualizarCargo(userId, novoCargo);

    return {
      id_usuario: atualizado.idUsuario,
      auth_id: atualizado.authId,
      nome: atualizado.nome,
      email: atualizado.email,
      telefone: atualizado.telefone,
      cargo: atualizado.cargo,
      id_endereco: atualizado.idEndereco,
      created_at: atualizado.createdAt,
      updated_at: atualizado.updatedAt,
    };
  }
}
