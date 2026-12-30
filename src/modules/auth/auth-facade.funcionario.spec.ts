import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { AuthFacadeService } from './auth-facade.service';
import { SignUpFuncionarioDto } from './dto/signup-funcionario.dto';
import { Cargo } from '../usuario/enums/cargo.enum';

describe('Cadastro de funcionário por propriedade', () => {
  const signUp = jest.fn();
  const deleteUser = jest.fn();
  const usuarios = { existePorEmail: jest.fn(), existePorEmailOuAuthId: jest.fn() };
  const vinculos = { criarFuncionario: jest.fn() };
  const auth = { getUserId: jest.fn(), exigirCargoNaPropriedade: jest.fn() };
  const service = new AuthFacadeService(
    { signUp } as any, usuarios as any, vinculos as any,
    { getAdminClient: () => ({ auth: { admin: { deleteUser } } }) } as any,
    auth as any, { logError: jest.fn() } as any,
  );
  const dto: SignUpFuncionarioDto = {
    email: 'funcionario@example.com',
    password: 'senha-temporaria',
    nome: 'Novo funcionário',
    cargo: Cargo.FUNCIONARIO,
    idPropriedade: 'fazenda-a',
  };

  beforeEach(() => {
    jest.resetAllMocks();
    auth.getUserId.mockResolvedValue('solicitante');
    auth.exigirCargoNaPropriedade.mockResolvedValue(Cargo.GERENTE);
    signUp.mockResolvedValue({ user: { id: 'auth-novo', identities: [{}] } });
    deleteUser.mockResolvedValue({ error: null });
    vinculos.criarFuncionario.mockResolvedValue({ idUsuario: 'novo' });
  });

  it('exige a propriedade antes de criar a identidade', async () => {
    await expect(service.registerFuncionario({ ...dto, idPropriedade: '' }, 'auth')).rejects.toThrow(BadRequestException);
    expect(signUp).not.toHaveBeenCalled();
  });

  it('nega o cadastro se o gerente não administra a propriedade de destino', async () => {
    auth.exigirCargoNaPropriedade.mockRejectedValue(new ForbiddenException());
    await expect(service.registerFuncionario({ ...dto, idPropriedade: 'fazenda-b' }, 'auth')).rejects.toThrow(ForbiddenException);
    expect(signUp).not.toHaveBeenCalled();
  });

  it('não permite que um gerente conceda cargo de gerente', async () => {
    await expect(service.registerFuncionario({ ...dto, cargo: Cargo.GERENTE }, 'auth')).rejects.toThrow(ForbiddenException);
    expect(signUp).not.toHaveBeenCalled();
  });

  it('grava perfil e cargo somente para a propriedade solicitada', async () => {
    await expect(service.registerFuncionario(dto, 'auth')).resolves.toMatchObject({ propriedades_vinculadas: ['fazenda-a'] });
    expect(vinculos.criarFuncionario).toHaveBeenCalledWith('solicitante', 'fazenda-a', expect.objectContaining({ authId: 'auth-novo' }), Cargo.FUNCIONARIO);
  });

  it('rejeita a resposta anonimizada para cadastro duplicado', async () => {
    signUp.mockResolvedValue({ user: { id: 'mascarado', identities: [] } });
    await expect(service.registerFuncionario(dto, 'auth')).rejects.toThrow(ConflictException);
    expect(vinculos.criarFuncionario).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('compensa a criação de identidade quando a gravação local falha', async () => {
    vinculos.criarFuncionario.mockRejectedValue(new Error('falha na transação'));
    await expect(service.registerFuncionario(dto, 'auth')).rejects.toThrow('falha na transação');
    expect(deleteUser).toHaveBeenCalledWith('auth-novo');
  });

  it('preserva a conta quando uma requisição concorrente já gravou o perfil', async () => {
    usuarios.existePorEmailOuAuthId.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    vinculos.criarFuncionario.mockRejectedValue(new Error('conflito na transação'));
    await expect(service.registerFuncionario(dto, 'auth')).rejects.toThrow('conflito na transação');
    expect(usuarios.existePorEmailOuAuthId).toHaveBeenLastCalledWith(null, 'auth-novo');
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
