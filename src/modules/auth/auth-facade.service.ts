import { Injectable, BadRequestException, ConflictException, ForbiddenException, InternalServerErrorException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { UsuarioRepositoryDrizzle } from '../usuario/repositories/usuario.repository.drizzle';
import { UsuarioPropriedadeRepositoryDrizzle } from '../usuario/repositories/usuario-propriedade.repository.drizzle';
import { LoggerService } from '../../core/logger/logger.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { AuthHelperService } from '../../core/services/auth-helper.service';
import { SignUpProprietarioDto } from './dto/signup-proprietario.dto';
import { SignUpFuncionarioDto } from './dto/signup-funcionario.dto';
import { Cargo, CARGOS_ADMINISTRACAO, ehCargoFuncionario, podeAdministrarCargo } from '../usuario/enums/cargo.enum';
import { formatDateFields } from '../../core/utils/date-formatter.utils';

/**
 * Facade Service para orquestrar fluxos completos de registro
 * Garante atomicidade: se auth falhar, não cria perfil
 */
@Injectable()
export class AuthFacadeService {
  constructor(
    private readonly authService: AuthService,
    private readonly usuarioRepository: UsuarioRepositoryDrizzle,
    private readonly usuarioPropriedadeRepository: UsuarioPropriedadeRepositoryDrizzle,
    private readonly supabaseService: SupabaseService,
    private readonly authHelper: AuthHelperService,
    private readonly logger: LoggerService,
  ) {}

  /**
   * Registra um proprietário: cria conta Supabase Auth + perfil no banco
   * Fluxo atômico: se qualquer etapa falhar, rollback é automático
   */
  async registerProprietario(dto: SignUpProprietarioDto) {
    if (dto.idEndereco) throw new BadRequestException('Cadastre o endereço após autenticar seu perfil.');
    this.logger.log('[AuthFacade] Iniciando registro de proprietário', { email: dto.email });

    // 1. Verificar se usuário já existe no banco
    const existingUser = await this.usuarioRepository.existePorEmail(dto.email);
    if (existingUser) {
      throw new ConflictException('Email já cadastrado no sistema');
    }

    // 2. Criar conta no Supabase Auth (pode falhar por email duplicado no auth)
    let authResult;
    try {
      authResult = await this.authService.signUp(dto.email, dto.password, {
        nome: dto.nome,
        telefone: dto.telefone,
      });
    } catch (error) {
      this.logger.logError(error, {
        module: 'AuthFacade',
        method: 'registerProprietario',
        context: 'supabase_auth_signup',
      });
      throw new BadRequestException(error.message || 'Erro ao criar conta de autenticação');
    }

    if (!authResult.user.id || !authResult.user.identities?.length ||
      await this.usuarioRepository.existePorEmailOuAuthId(dto.email, authResult.user.id)) {
      throw new ConflictException('Não foi possível criar uma nova identidade para este email.');
    }

    // 3. Criar perfil no banco (rollback automático se falhar)
    try {
      const perfil = await this.usuarioRepository.criar(
        {
          nome: dto.nome,
          telefone: dto.telefone,
          idEndereco: dto.idEndereco,
          cargo: Cargo.PROPRIETARIO,
        },
        dto.email,
        authResult.user.id,
      );

      this.logger.log('[AuthFacade] Proprietário registrado com sucesso', {
        userId: perfil.idUsuario,
        email: dto.email,
      });

      return {
        message: 'Proprietário registrado com sucesso. Verifique seu email para confirmar a conta.',
        user: formatDateFields(perfil),
        session: authResult.session,
      };
    } catch (error) {
      // Rollback: deletar conta do Supabase Auth se criar perfil falhar
      this.logger.logError(error, {
        module: 'AuthFacade',
        method: 'registerProprietario',
        context: 'criar_perfil_rollback',
        authId: authResult.user.id,
      });

      try {
        if (!await this.usuarioRepository.existePorEmailOuAuthId(null, authResult.user.id)) {
          const { error: falha } = await this.supabaseService.getAdminClient().auth.admin.deleteUser(authResult.user.id);
          if (falha) throw falha;
          this.logger.log('[AuthFacade] Rollback: conta de autenticação deletada', { authId: authResult.user.id });
        }
      } catch (rollbackError) {
        this.logger.logError(rollbackError, {
          module: 'AuthFacade',
          method: 'registerProprietario',
          context: 'rollback_falhou',
        });
      }

      throw new InternalServerErrorException('Erro ao criar perfil. Tente novamente.');
    }
  }

  async registerFuncionario(dto: SignUpFuncionarioDto, authId: string) {
    if (!dto.idPropriedade) throw new BadRequestException('Informe a propriedade do funcionário.');
    if (!ehCargoFuncionario(dto.cargo)) throw new BadRequestException('Cargo de funcionário inválido.');

    const solicitante = await this.authHelper.getUserId({ sub: authId });
    const cargoLocal = await this.authHelper.exigirCargoNaPropriedade(solicitante, dto.idPropriedade, CARGOS_ADMINISTRACAO);
    if (!podeAdministrarCargo(cargoLocal, dto.cargo)) {
      throw new ForbiddenException('Sem permissão para atribuir este cargo na propriedade.');
    }
    if (await this.usuarioRepository.existePorEmail(dto.email)) {
      throw new ConflictException('Email já cadastrado no sistema.');
    }

    const { user } = await this.authService.signUp(dto.email, dto.password, { nome: dto.nome, telefone: dto.telefone });
    if (!user.id || !user.identities?.length || await this.usuarioRepository.existePorEmailOuAuthId(dto.email, user.id)) {
      throw new ConflictException('Não foi possível criar uma nova identidade para este email.');
    }

    try {
      const perfil = await this.usuarioPropriedadeRepository.criarFuncionario(solicitante, dto.idPropriedade, {
        authId: user.id,
        nome: dto.nome,
        email: dto.email,
        telefone: dto.telefone,
        idEndereco: dto.idEndereco,
      }, dto.cargo);
      return {
        message: 'Funcionário registrado com sucesso.',
        user: formatDateFields(perfil),
        propriedades_vinculadas: [dto.idPropriedade],
      };
    } catch (error) {
      // Um conflito concorrente pode ter persistido o perfil desta mesma identidade.
      // Nesse caso a conta de autenticação continua associada ao cadastro vencedor.
      try {
        if (!await this.usuarioRepository.existePorEmailOuAuthId(null, user.id)) {
          const { error: falha } = await this.supabaseService.getAdminClient().auth.admin.deleteUser(user.id);
          if (falha) throw falha;
        }
      } catch (falha) {
        this.logger.logError(falha, { module: 'AuthFacade', method: 'registerFuncionario', context: 'compensacao', authId: user.id });
      }
      throw error;
    }
  }
}
