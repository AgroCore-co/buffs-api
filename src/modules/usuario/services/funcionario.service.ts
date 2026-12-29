import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthHelperService } from 'src/core/services/auth-helper.service';
import { Cargo, CARGOS_ADMINISTRACAO } from '../enums/cargo.enum';
import { UsuarioPropriedadeRepositoryDrizzle } from '../repositories';

@Injectable()
export class FuncionarioService {
  constructor(
    private readonly auth: AuthHelperService,
    private readonly vinculos: UsuarioPropriedadeRepositoryDrizzle,
  ) {}

  async listarFuncionariosPorPropriedade(idPropriedade: string, authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    await this.auth.exigirCargoNaPropriedade(solicitante, idPropriedade, CARGOS_ADMINISTRACAO);
    const funcionarios = await this.vinculos.listarUsuariosPorPropriedade(idPropriedade);
    return funcionarios.map(func => ({
      id_usuario: func.idUsuario,
      nome: func.nome,
      email: func.email,
      telefone: func.telefone,
      cargo: func.cargo,
      created_at: func.createdAt,
    }));
  }

  async listarMeusFuncionarios(authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    const propriedades = await this.auth.listarPropriedadesPorCargo(solicitante, CARGOS_ADMINISTRACAO);
    const funcionarios = await this.vinculos.listarUsuariosPorPropriedades(propriedades);
    return funcionarios.map(func => ({
      id_usuario: func.idUsuario,
      nome: func.nome,
      email: func.email,
      telefone: func.telefone,
      cargo: func.cargo,
      created_at: func.createdAt,
      propriedade: func.propriedade.nome,
      id_propriedade: func.propriedade.id_propriedade,
    }));
  }

  async vincularFuncionario(idUsuario: string, idPropriedade: string, cargo: Cargo, authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    await this.vinculos.vincularFuncionario(solicitante, idUsuario, idPropriedade, cargo);
    return { id_usuario: idUsuario, id_propriedade: idPropriedade, cargo };
  }

  async atualizarCargo(idUsuario: string, idPropriedade: string, cargo: Cargo, authId: string) {
    const solicitante = await this.auth.getUserId({ sub: authId });
    await this.vinculos.atualizarCargoDoVinculo(solicitante, idUsuario, idPropriedade, cargo);
    return { id_usuario: idUsuario, id_propriedade: idPropriedade, cargo };
  }

  async desvincularFuncionario(idUsuario: string, idPropriedade: string | undefined, authId: string) {
    if (!idPropriedade) throw new BadRequestException('Informe a propriedade do desligamento.');
    const solicitante = await this.auth.getUserId({ sub: authId });
    await this.vinculos.desligarFuncionario(solicitante, idUsuario, idPropriedade);
    return { message: 'Funcionário desvinculado com sucesso.', id_propriedade: idPropriedade };
  }
}
