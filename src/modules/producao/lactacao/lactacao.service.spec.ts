import { BadRequestException } from '@nestjs/common';
import { LactacaoService } from './lactacao.service';

describe('LactacaoService — consistência do animal', () => {
  const dto = { idBufala: 'animal', idPropriedade: 'fazenda', dtParto: '2025-01-01', padraoDias: 305 };
  let ciclos: any;
  let animais: any;
  let service: LactacaoService;

  beforeEach(() => {
    ciclos = { listarTodos: jest.fn().mockResolvedValue({ registros: [], total: 0 }), criar: jest.fn().mockResolvedValue({ ...dto }), buscarPorId: jest.fn(), atualizar: jest.fn() };
    animais = { findById: jest.fn() };
    const auth = { getUserPropriedades: jest.fn().mockResolvedValue(['fazenda']), getUserId: jest.fn().mockResolvedValue('usuario'), validatePropriedadeAccess: jest.fn().mockResolvedValue(undefined) };
    const logger = { log: jest.fn(), logError: jest.fn() };
    service = new LactacaoService(ciclos, animais, {} as any, {} as any, auth as any, logger as any, {} as any);
  });

  it('limita a listagem geral às propriedades do usuário', async () => {
    await service.findAll({ page: 2, limit: 5 }, { sub: 'auth' });
    expect(ciclos.listarTodos).toHaveBeenCalledWith(2, 5, ['fazenda']);
  });

  it('rejeita criação de ciclo para macho antes da gravação', async () => {
    animais.findById.mockResolvedValue({ sexo: 'M', idPropriedade: 'fazenda' });
    await expect(service.create(dto, {})).rejects.toBeInstanceOf(BadRequestException);
    expect(ciclos.criar).not.toHaveBeenCalled();
  });

  it('permite criação para fêmea da propriedade', async () => {
    animais.findById.mockResolvedValue({ sexo: 'F', idPropriedade: 'fazenda' });
    await expect(service.create(dto, {})).resolves.toMatchObject(dto);
    expect(ciclos.criar).toHaveBeenCalledTimes(1);
  });

  it('rejeita animal de outra propriedade antes da gravação', async () => {
    animais.findById.mockResolvedValue({ sexo: 'F', idPropriedade: 'outra' });
    await expect(service.create(dto, {})).rejects.toBeInstanceOf(BadRequestException);
    expect(ciclos.criar).not.toHaveBeenCalled();
  });

  it('rejeita alteração de ciclo para animal macho', async () => {
    ciclos.buscarPorId.mockResolvedValue({ ...dto, idCicloLactacao: 'ciclo' });
    animais.findById.mockResolvedValue({ sexo: 'M', idPropriedade: 'fazenda' });
    await expect(service.update('ciclo', { idBufala: 'macho' }, {})).rejects.toBeInstanceOf(BadRequestException);
    expect(ciclos.atualizar).not.toHaveBeenCalled();
  });

  it('rejeita troca de propriedade do ciclo antes da gravação', async () => {
    ciclos.buscarPorId.mockResolvedValue({ ...dto, idCicloLactacao: 'ciclo' });
    await expect(service.update('ciclo', { idPropriedade: 'outra' }, {})).rejects.toThrow(BadRequestException);
    expect(ciclos.atualizar).not.toHaveBeenCalled();
  });
});
