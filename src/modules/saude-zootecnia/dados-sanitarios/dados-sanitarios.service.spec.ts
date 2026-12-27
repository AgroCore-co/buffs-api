import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AlertasService } from '../../alerta/alerta.service';
import { DatabaseService } from '../../../core/database/database.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { DadosSanitariosRepositoryDrizzle } from './repositories';
import { DadosSanitariosService } from './dados-sanitarios.service';

describe('DadosSanitariosService', () => {
  let service: DadosSanitariosService;
  let repository: jest.Mocked<DadosSanitariosRepositoryDrizzle>;
  let authHelper: jest.Mocked<AuthHelperService>;

  beforeEach(() => {
    repository = {
      findAnimal: jest.fn(),
      findById: jest.fn(),
      findByBufalo: jest.fn(),
      findAll: jest.fn(),
      findMedicacaoById: jest.fn(),
      create: jest.fn(),
      softDelete: jest.fn(),
      findByPropriedade: jest.fn(),
      findByIdIncludingDeleted: jest.fn(),
      restore: jest.fn(),
      findAllWithDeleted: jest.fn(),
      update: jest.fn(),
    } as unknown as jest.Mocked<DadosSanitariosRepositoryDrizzle>;

    const alertasService = {} as AlertasService;
    const logger = {} as LoggerService;
    const databaseService = {} as DatabaseService;

    authHelper = {
      getUserId: jest.fn(),
      getUserPropriedades: jest.fn(),
      validatePropriedadeAccess: jest.fn(),
    } as unknown as jest.Mocked<AuthHelperService>;

    authHelper.validatePropriedadeAccess.mockResolvedValue();
    authHelper.getUserId.mockResolvedValue('user-1');
    authHelper.getUserPropriedades.mockResolvedValue(['prop-1']);
    repository.findAnimal.mockResolvedValue({ idBufalo: 'animal-1', idPropriedade: 'prop-1', deletedAt: null } as any);

    service = new DadosSanitariosService(repository, logger, databaseService, authHelper, alertasService);
  });

  it('deve validar ownership ao listar por propriedade', async () => {
    repository.findByPropriedade.mockResolvedValue({ data: [], total: 0 } as any);

    await service.findByPropriedade('prop-1', { page: 1, limit: 10 }, 'user-1');

    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('user-1', 'prop-1');
  });

  it('deve restaurar quando registro estiver removido', async () => {
    repository.findByIdIncludingDeleted.mockResolvedValue({
      idSanit: 'san-1',
      idBufalo: 'animal-1',
      deletedAt: '2026-04-14T10:00:00.000Z',
    } as any);
    repository.restore.mockResolvedValue({ idSanit: 'san-1', deletedAt: null } as any);

    const result = await service.restore('san-1', 'user-1');

    expect(repository.restore).toHaveBeenCalledWith('san-1');
    expect(result).toMatchObject({ message: 'Registro restaurado com sucesso' });
  });

  it('deve falhar restore quando registro nao esta removido', async () => {
    repository.findByIdIncludingDeleted.mockResolvedValue({
      idSanit: 'san-1',
      idBufalo: 'animal-1',
      deletedAt: null,
    } as any);

    await expect(service.restore('san-1', 'user-1')).rejects.toThrow(BadRequestException);
    expect(repository.restore).not.toHaveBeenCalled();
  });

  it('deve usar mensagem segura ao capturar erro desconhecido na migracao', async () => {
    repository.findAllWithDeleted.mockResolvedValue([
      {
        idSanit: 'san-1',
        doenca: 'Mastiti',
      },
    ] as any);
    repository.update.mockRejectedValue('erro sem objeto Error');

    const result = await service.migrarNormalizacaoDoencas();

    expect(result).toMatchObject({
      atualizados: 0,
      erros: [{ id: 'san-1', erro: 'erro sem objeto Error' }],
    });
  });
  it('restringe listagens normais e históricas às propriedades do usuário', async () => {
    repository.findAll.mockResolvedValue({ data: [], total: 0 });
    repository.findAllWithDeleted.mockResolvedValue([]);
    await service.findAll({ page: 1, limit: 10 }, 'user-1');
    await service.findAllWithDeleted('user-1');
    expect(repository.findAll).toHaveBeenCalledWith(10, 0, ['prop-1']);
    expect(repository.findAllWithDeleted).toHaveBeenCalledWith(['prop-1']);
  });

  it('nega a leitura de registros de búfalo de outra propriedade', async () => {
    repository.findAnimal.mockResolvedValue({ idBufalo: 'animal-2', idPropriedade: 'prop-2' } as any);
    authHelper.validatePropriedadeAccess.mockRejectedValue(new Error('acesso negado'));
    await expect(service.findByBufalo('animal-2', {}, 'user-1')).rejects.toThrow('acesso negado');
    expect(repository.findByBufalo).not.toHaveBeenCalled();
  });

  it.each(['findOne', 'remove', 'restore', 'update'] as const)('nega %s em registro sanitário alheio', async (acao) => {
    repository.findById.mockResolvedValue({ idSanit: 's2', idBufalo: 'animal-2', idMedicao: 'med-2' } as any);
    repository.findByIdIncludingDeleted.mockResolvedValue({ idSanit: 's2', idBufalo: 'animal-2', deletedAt: '2026-01-01' } as any);
    repository.findAnimal.mockResolvedValue({ idBufalo: 'animal-2', idPropriedade: 'prop-2' } as any);
    authHelper.validatePropriedadeAccess.mockRejectedValue(new Error('acesso negado'));
    const operation = acao === 'update' ? service.update('s2', { doenca: 'Teste' }, 'user-1') : service[acao]('s2', 'user-1');
    await expect(operation).rejects.toThrow('acesso negado');
    expect(repository.update).not.toHaveBeenCalled();
    expect(repository.softDelete).not.toHaveBeenCalled();
    expect(repository.restore).not.toHaveBeenCalled();
  });

  it('rejeita medicação de outra propriedade mesmo para usuário com acesso a ambas', async () => {
    repository.findMedicacaoById.mockResolvedValue({ idPropriedade: 'prop-2', deletedAt: null } as any);
    await expect(service.create({ idBufalo: 'animal-1', idMedicao: 'med-2' } as any, 'auth-1')).rejects.toThrow(BadRequestException);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('nega cadastro sanitário em animal de outra propriedade', async () => {
    repository.findAnimal.mockResolvedValue({ idBufalo: 'animal-2', idPropriedade: 'prop-2' } as any);
    authHelper.validatePropriedadeAccess.mockRejectedValue(new Error('acesso negado'));
    await expect(service.create({ idBufalo: 'animal-2', idMedicao: 'med-2' } as any, 'auth-1')).rejects.toThrow('acesso negado');
    expect(repository.create).not.toHaveBeenCalled();
  });

  it.each(['idBufalo', 'idMedicao'])('rejeita desvincular %s no update', async (campo) => {
    repository.findById.mockResolvedValue({ idSanit: 's1', idBufalo: 'animal-1', idMedicao: 'med-1' } as any);
    await expect(service.update('s1', { [campo]: null } as any, 'user-1')).rejects.toThrow(BadRequestException);
    expect(repository.update).not.toHaveBeenCalled();
  });

});
