import { ForbiddenException, Injectable, NotFoundException, Logger } from '@nestjs/common';
import { CacheService, CacheKeys } from '../cache';
import { UsuarioRepositoryDrizzle } from '../../modules/usuario/repositories/usuario.repository.drizzle';
import { UsuarioPropriedadeRepositoryDrizzle } from '../../modules/usuario/repositories/usuario-propriedade.repository.drizzle';
import { PropriedadeRepositoryHelper } from '../../modules/usuario/repositories/helper/propriedade.repository.helper';

import { contextoOrganizacao } from '../organizacao/contexto-organizacao';
import { Cargo, ehCargoFuncionario } from '../../modules/usuario/enums/cargo.enum';

/**
 * Serviço centralizado para lógica de autenticação e autorização
 * Elimina duplicação de código entre os serviços que precisam verificar
 * usuário autenticado e suas propriedades associadas.
 *
 * @class AuthHelperService
 */
@Injectable()
export class AuthHelperService {
  private readonly logger = new Logger(AuthHelperService.name);

  constructor(
    private readonly usuarioRepository: UsuarioRepositoryDrizzle,
    private readonly usuarioPropriedadeRepository: UsuarioPropriedadeRepositoryDrizzle,
    private readonly propriedadeHelper: PropriedadeRepositoryHelper,
    private readonly cacheService: CacheService,
  ) {}

  /** Resolve o perfil local pela identidade autenticada no Supabase. */
  async getUserId(user: { sub?: string; email?: string }): Promise<string> {
    if (!user?.sub) {
      throw new NotFoundException('Identidade autenticada não encontrada.');
    }
    const perfil = await this.usuarioRepository.buscarPorAuthId(user.sub);
    if (!perfil) {
      throw new NotFoundException('Perfil de usuário não encontrado.');
    }
    return perfil.idUsuario;
  }

  /** Resolve o escopo operacional de uma requisição autenticada. */
  async getPropriedadesDoUsuario(user: { sub?: string }): Promise<string[]> {
    return this.getUserPropriedades(await this.getUserId(user));
  }

  async getCargosPorPropriedade(userId: string): Promise<Map<string, Cargo>> {
    const contexto = contextoOrganizacao.getStore();
    if (contexto?.idOrganizacao === null) return new Map();
    const organizacao = contexto?.idOrganizacao ?? undefined;
    const [propriedades, vinculos] = await Promise.all([
      this.propriedadeHelper.listarPorDono(userId, organizacao),
      this.usuarioPropriedadeRepository.listarCargosAtivos(userId, organizacao),
    ]);
    const cargos = new Map<string, Cargo>();
    for (const vinculo of vinculos) {
      if (ehCargoFuncionario(vinculo.cargo)) cargos.set(vinculo.idPropriedade, vinculo.cargo);
    }
    for (const propriedade of propriedades) cargos.set(propriedade, Cargo.PROPRIETARIO);
    return cargos;
  }

  async exigirCargoNaPropriedade(userId: string, propriedade: string, permitidos: readonly Cargo[]): Promise<Cargo> {
    const cargo = (await this.getCargosPorPropriedade(userId)).get(propriedade);
    if (!cargo || !permitidos.includes(cargo)) throw new ForbiddenException('Sem permissão para esta operação na propriedade.');
    return cargo;
  }

  async listarPropriedadesPorCargo(userId: string, permitidos: readonly Cargo[]): Promise<string[]> {
    return [...await this.getCargosPorPropriedade(userId)].filter(([, cargo]) => permitidos.includes(cargo)).map(([id]) => id);
  }

  /** Consulta apenas propriedades ativas e reflete alterações de vínculos sem cache. */
  async getUserPropriedades(userId: string): Promise<string[]> {
    const contexto = contextoOrganizacao.getStore();
    const organizacao = contexto?.idOrganizacao ?? undefined;
    const [comoDono, comoFuncionario] = contexto?.idOrganizacao === null
      ? [[], []]
      : await Promise.all([
        this.propriedadeHelper.listarPorDono(userId, organizacao),
        this.usuarioPropriedadeRepository.listarPropriedadesAtivasPorUsuario(userId, organizacao),
      ]);
    const propriedades = [...new Set([...comoDono, ...comoFuncionario])];

    if (propriedades.length === 0) {
      throw new NotFoundException('Usuário não está associado a nenhuma propriedade.');
    }
    return propriedades;
  }

  /**
   * Invalida cache de propriedades do usuário.
   * Deve ser chamado quando usuário é vinculado/desvinculado de propriedades.
   *
   * @param userId - ID do usuário
   */
  async invalidarCachePropriedades(userId: string): Promise<void> {
    const cacheKey = CacheKeys.userProperties(userId);
    await this.cacheService.del(cacheKey);
    this.logger.log(`Cache de propriedades invalidado para usuário: ${userId}`);
  }

  /**
   * Valida se o usuário tem acesso a uma propriedade específica.
   *
   * @param userId - ID do usuário
   * @param propriedadeId - ID da propriedade a validar
   * @returns true se o usuário tem acesso, false caso contrário
   */
  async hasAccessToPropriedade(userId: string, propriedadeId: string): Promise<boolean> {
    const propriedadesUsuario = await this.getUserPropriedades(userId);
    return propriedadesUsuario.includes(propriedadeId);
  }

  /**
   * Valida se o usuário tem acesso a uma propriedade e lança exceção caso não tenha.
   *
   * @param userId - ID do usuário
   * @param propriedadeId - ID da propriedade a validar
   * @throws NotFoundException se o usuário não tiver acesso à propriedade
   */
  async validatePropriedadeAccess(userId: string, propriedadeId: string): Promise<void> {
    const hasAccess = await this.hasAccessToPropriedade(userId, propriedadeId);
    if (!hasAccess) {
      this.logger.warn(`Acesso negado: usuário ${userId} tentou acessar propriedade ${propriedadeId}`);
      throw new NotFoundException('Você não tem acesso a esta propriedade.');
    }
  }
}
