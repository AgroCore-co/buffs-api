import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Cargo } from '../usuario/enums/cargo.enum';
import { EnderecoService } from './endereco/endereco.service';
import { LoteService } from './lote/lote.service';

describe('Permissões de gestão por propriedade', () => {
  const usuario = { sub: 'auth', cargo: Cargo.PROPRIETARIO };

  it('nega alterações de lote quando a titularidade vem de outra fazenda', async () => {
    const auth = {
      getUserId: jest.fn().mockResolvedValue('usuario'),
      exigirCargoNaPropriedade: jest.fn().mockRejectedValue(new ForbiddenException()),
    } as any;
    const repo = { buscarPorId: jest.fn().mockResolvedValue({ idPropriedade: 'fazenda-b' }), atualizar: jest.fn() } as any;
    const service = new LoteService(repo, {} as any, auth, {} as any);
    await expect(service.update('lote', { nomeLote: 'Novo' }, usuario)).rejects.toThrow(ForbiddenException);
    expect(auth.exigirCargoNaPropriedade).toHaveBeenCalledWith('usuario', 'fazenda-b', [Cargo.PROPRIETARIO]);
    expect(repo.atualizar).not.toHaveBeenCalled();
  });

  it('nega editar endereço compartilhado com fazenda sem permissão', async () => {
    const auth = {
      getUserId: jest.fn().mockResolvedValue('usuario'),
      listarPropriedadesPorCargo: jest.fn().mockResolvedValue(['fazenda-a']),
    } as any;
    const repo = {
      listarPropriedadesAtivasDoEndereco: jest.fn().mockResolvedValue([{ id: 'fazenda-a' }, { id: 'fazenda-b' }]),
      atualizar: jest.fn(),
    } as any;
    const service = new EnderecoService(repo, auth, {} as any);
    await expect(service.update('endereco', { cidade: 'Nova' }, usuario)).rejects.toThrow(NotFoundException);
    expect(repo.atualizar).not.toHaveBeenCalled();
  });
});
