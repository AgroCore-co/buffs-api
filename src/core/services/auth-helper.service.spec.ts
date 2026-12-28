import { AuthHelperService } from './auth-helper.service';
import { NotFoundException } from '@nestjs/common';

describe('AuthHelperService - fronteira de autorização', () => {
  const usuarios = { buscarPorAuthId: jest.fn(), buscarPorEmail: jest.fn() };
  const vinculos = { listarPropriedadesAtivasPorUsuario: jest.fn() };
  const propriedades = { listarPorDono: jest.fn() };
  const cache = { get: jest.fn(), set: jest.fn(), del: jest.fn() };
  const helper = new AuthHelperService(usuarios as any, vinculos as any, propriedades as any, cache as any);
  beforeEach(() => jest.resetAllMocks());

  it('resolve identidade pelo sub e não pelo e-mail de outra conta', async () => {
    usuarios.buscarPorAuthId.mockResolvedValue({ idUsuario: 'usuario-correto' });
    await expect(helper.getUserId({ sub: 'auth-1', email: 'outro@example.com' })).resolves.toBe('usuario-correto');
    expect(usuarios.buscarPorEmail).not.toHaveBeenCalled();
  });

  it('não usa e-mail como alternativa quando o sub não tem perfil', async () => {
    usuarios.buscarPorAuthId.mockResolvedValue(null);
    await expect(helper.getUserId({ sub: 'auth-1', email: 'outro@example.com' })).rejects.toThrow(NotFoundException);
    expect(usuarios.buscarPorEmail).not.toHaveBeenCalled();
  });

  it('exige o sub mesmo quando existe um perfil para o e-mail', async () => {
    usuarios.buscarPorEmail.mockResolvedValue({ idUsuario: 'outra-conta' });
    await expect(helper.getUserId({ email: 'outra@example.com' })).rejects.toThrow(NotFoundException);
    expect(usuarios.buscarPorEmail).not.toHaveBeenCalled();
  });

  it('reflete a revogação de vínculo sem confiar em cache antigo', async () => {
    propriedades.listarPorDono.mockResolvedValue([]);
    vinculos.listarPropriedadesAtivasPorUsuario.mockResolvedValueOnce(['prop-a']).mockResolvedValueOnce([]);
    cache.get.mockResolvedValue(['prop-a']);
    await expect(helper.getUserPropriedades('usuario')).resolves.toEqual(['prop-a']);
    await expect(helper.getUserPropriedades('usuario')).rejects.toThrow(NotFoundException);
    expect(cache.get).not.toHaveBeenCalled();
  });
});
