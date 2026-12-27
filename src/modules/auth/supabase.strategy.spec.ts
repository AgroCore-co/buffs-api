import { SupabaseStrategy } from './supabase.strategy';
import { UnauthorizedException } from '@nestjs/common';

describe('SupabaseStrategy - identidade e autorização', () => {
  const repository = { buscarPorAuthId: jest.fn() };
  const logger = { logError: jest.fn() };
  const strategy = new SupabaseStrategy({ get: () => 'secret-test' } as any, repository as any, logger as any);

  beforeEach(() => jest.resetAllMocks());

  it('não aceita cargo, ID ou nome do token no lugar do perfil do banco', async () => {
    repository.buscarPorAuthId.mockResolvedValue({ cargo: 'FUNCIONARIO', idUsuario: 'interno', nome: 'Real' });
    const user = await strategy.validate({ sub: 'auth-real', id: 'outro', cargo: 'PROPRIETARIO', id_usuario: 'outro', nome: 'Falso' });
    expect(user).toMatchObject({ sub: 'auth-real', id: 'auth-real', cargo: 'FUNCIONARIO', id_usuario: 'interno', nome: 'Real' });
  });

  it('não dá privilégios a uma identidade sem perfil', async () => {
    repository.buscarPorAuthId.mockResolvedValue(null);
    const user = await strategy.validate({ sub: 'auth-novo', cargo: 'PROPRIETARIO', id_usuario: 'outro' });
    expect(user).toMatchObject({ id: 'auth-novo', cargo: null, id_usuario: null });
  });

  it('rejeita token sem sub', async () => {
    await expect(strategy.validate({})).rejects.toThrow(UnauthorizedException);
  });
});
