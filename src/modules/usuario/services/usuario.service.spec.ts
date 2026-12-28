import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Cargo } from '../enums/cargo.enum';
import { UsuarioService } from './usuario.service';

describe('UsuarioService e escopo de administração', () => {
  const usuarios = { listarPorIds: jest.fn(), buscarPorId: jest.fn(), atualizar: jest.fn() };
  const vinculos = { listarUsuariosPorPropriedades: jest.fn() };
  const propriedades = { listarDonosPorPropriedades: jest.fn() };
  const auth = { getUserId: jest.fn(), listarPropriedadesPorCargo: jest.fn(), getCargosPorPropriedade: jest.fn() };
  const service = new UsuarioService(auth as any, usuarios as any, vinculos as any, propriedades as any);

  beforeEach(() => {
    jest.resetAllMocks();
    auth.getUserId.mockResolvedValue('solicitante');
    auth.listarPropriedadesPorCargo.mockResolvedValue(['fazenda-a']);
  });

  it('lista somente perfis das propriedades em que o solicitante tem cargo administrativo', async () => {
    vinculos.listarUsuariosPorPropriedades.mockResolvedValue([{ idUsuario: 'func-1' }, { idUsuario: 'func-1' }]);
    propriedades.listarDonosPorPropriedades.mockResolvedValue(['dono-a']);
    usuarios.listarPorIds.mockResolvedValue([{ idUsuario: 'func-1' }]);
    expect(await service.findAll('auth')).toMatchObject([{ id_usuario: 'func-1' }]);
    expect(vinculos.listarUsuariosPorPropriedades).toHaveBeenCalledWith(['fazenda-a']);
    expect(usuarios.listarPorIds).toHaveBeenCalledWith(['solicitante', 'dono-a', 'func-1']);
  });

  it('nega consultar um funcionário da fazenda onde o solicitante não administra', async () => {
    auth.getCargosPorPropriedade.mockResolvedValue(new Map([['fazenda-b', Cargo.FUNCIONARIO]]));
    await expect(service.findOne('func-1', 'auth')).rejects.toThrow(NotFoundException);
    expect(usuarios.buscarPorId).not.toHaveBeenCalled();
  });

  it('devolve apenas os cargos visíveis no escopo administrativo', async () => {
    auth.getCargosPorPropriedade.mockResolvedValue(new Map([['fazenda-a', Cargo.FUNCIONARIO], ['fazenda-b', Cargo.GERENTE]]));
    usuarios.buscarPorId.mockResolvedValue({ idUsuario: 'func-1' });
    expect(await service.findOne('func-1', 'auth')).toMatchObject({
      cargos_por_propriedade: [{ id_propriedade: 'fazenda-a', cargo: Cargo.FUNCIONARIO }],
    });
  });

  it('impede editar o perfil global de outro usuário', async () => {
    await expect(service.update('func-1', { nome: 'Nome novo' }, 'auth')).rejects.toThrow(ForbiddenException);
    expect(usuarios.atualizar).not.toHaveBeenCalled();
  });

  it('permite ao titular editar seus dados e receber seus cargos por propriedade', async () => {
    usuarios.buscarPorId.mockResolvedValue({ idUsuario: 'solicitante' });
    auth.getCargosPorPropriedade.mockResolvedValue(new Map([['fazenda-a', Cargo.GERENTE]]));
    const dto = { nome: 'Nome novo' };
    expect(await service.update('solicitante', dto, 'auth')).toMatchObject({
      cargos_por_propriedade: [{ id_propriedade: 'fazenda-a', cargo: Cargo.GERENTE }],
    });
    expect(usuarios.atualizar).toHaveBeenCalledWith('solicitante', dto);
  });
});
