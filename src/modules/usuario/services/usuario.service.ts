import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthHelperService } from 'src/core/services/auth-helper.service';
import { UpdateUsuarioDto } from '../dto/update-usuario.dto';
import { CARGOS_ADMINISTRACAO } from '../enums/cargo.enum';
import { UsuarioRepositoryDrizzle, UsuarioPropriedadeRepositoryDrizzle, PropriedadeRepositoryHelper } from '../repositories';

type Perfil = NonNullable<Awaited<ReturnType<UsuarioRepositoryDrizzle['buscarPorId']>>>;

@Injectable()
export class UsuarioService {
  constructor(
    private readonly auth: AuthHelperService,
    private readonly usuarios: UsuarioRepositoryDrizzle,
    private readonly vinculos: UsuarioPropriedadeRepositoryDrizzle,
    private readonly propriedades: PropriedadeRepositoryHelper,
  ) {}

  async findAll(authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    const propriedades = await this.auth.listarPropriedadesPorCargo(solicitante, CARGOS_ADMINISTRACAO);
    if (!propriedades.length) throw new ForbiddenException('Nenhuma propriedade administrada pelo usuário.');

    const [funcionarios, donos] = await Promise.all([
      this.vinculos.listarUsuariosPorPropriedades(propriedades),
      this.propriedades.listarDonosPorPropriedades(propriedades),
    ]);
    const ids = [...new Set([solicitante, ...donos, ...funcionarios.map(func => func.idUsuario)])];
    return (await this.usuarios.listarPorIds(ids)).map(perfil => this.formatarPerfil(perfil));
  }

  async findOwnProfile(idUsuario: string) {
    const [perfil, cargos] = await Promise.all([
      this.buscarPerfil(idUsuario),
      this.auth.getCargosPorPropriedade(idUsuario),
    ]);
    return {
      ...this.formatarPerfil(perfil),
      cargos_por_propriedade: [...cargos].map(([id, cargo]) => ({ id_propriedade: id, cargo })),
    };
  }

  async findOne(id: string, authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    if (solicitante === id) return this.findOwnProfile(id);
    const [escopo, cargos] = await Promise.all([
      this.auth.listarPropriedadesPorCargo(solicitante, CARGOS_ADMINISTRACAO),
      this.auth.getCargosPorPropriedade(id),
    ]);
    const visiveis = [...cargos].filter(([propriedade]) => escopo.includes(propriedade));
    if (!visiveis.length) throw new NotFoundException('Usuário não encontrado.');
    return {
      ...this.formatarPerfil(await this.buscarPerfil(id)),
      cargos_por_propriedade: visiveis.map(([propriedade, cargo]) => ({ id_propriedade: propriedade, cargo })),
    };
  }

  async update(id: string, dto: UpdateUsuarioDto, authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    if (solicitante !== id) throw new ForbiddenException('Apenas o titular pode alterar seu perfil.');
    const perfil = await this.buscarPerfil(id);
    if (dto.idEndereco && dto.idEndereco !== perfil.idEndereco) {
      throw new ForbiddenException('Endereço sem vínculo com o perfil.');
    }
    await this.usuarios.atualizar(id, dto);
    return this.findOwnProfile(id);
  }

  private async buscarPerfil(id: string): Promise<Perfil> {
    const perfil = await this.usuarios.buscarPorId(id);
    if (!perfil) throw new NotFoundException('Usuário não encontrado.');
    return perfil;
  }

  private formatarPerfil(perfil: Perfil) {
    const e = perfil.endereco;
    return {
      id_usuario: perfil.idUsuario,
      auth_id: perfil.authId,
      nome: perfil.nome,
      email: perfil.email,
      telefone: perfil.telefone,
      cargo: perfil.cargo,
      id_endereco: perfil.idEndereco,
      created_at: perfil.createdAt,
      updated_at: perfil.updatedAt,
      endereco: e ? {
        id_endereco: e.idEndereco,
        estado: e.estado,
        cidade: e.cidade,
        bairro: e.bairro,
        rua: e.rua,
        numero: e.numero,
        cep: e.cep,
        ponto_referencia: e.pontoReferencia,
      } : null,
    };
  }
}
