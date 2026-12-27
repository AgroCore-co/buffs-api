import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CacheService } from '../../../core/cache/cache.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { CreateMedicacaoDto } from './dto/create-medicacao.dto';
import { TipoTratamentoMedicacao } from './enums';
import { MedicamentosRepositoryDrizzle } from './repositories';
import { MedicamentosService } from './medicamentos.service';

describe('MedicamentosService', () => {
  let service: MedicamentosService;
  let repository: jest.Mocked<MedicamentosRepositoryDrizzle>;
  let authHelper: jest.Mocked<AuthHelperService>;
  let cacheService: jest.Mocked<CacheService>;

  beforeEach(() => {
    repository = {
      possuiRegistrosSanitarios: jest.fn(),
      findAll: jest.fn(),
      findAllWithDeleted: jest.fn(),
      createFromDto: jest.fn(),
      findByPropriedade: jest.fn(),
      findById: jest.fn(),
      findByIdIncludingDeleted: jest.fn(),
      updateFromDto: jest.fn(),
      softDelete: jest.fn(),
      restore: jest.fn(),
    } as unknown as jest.Mocked<MedicamentosRepositoryDrizzle>;

    const logger = {} as LoggerService;

    authHelper = {
      getUserId: jest.fn(),
      getUserPropriedades: jest.fn(),
      validatePropriedadeAccess: jest.fn(),
    } as unknown as jest.Mocked<AuthHelperService>;
    authHelper.validatePropriedadeAccess.mockResolvedValue();
    authHelper.getUserId.mockResolvedValue('user-1');
    authHelper.getUserPropriedades.mockResolvedValue(['prop-1']);

    cacheService = {
      getOrSet: jest.fn(),
      del: jest.fn(),
    } as unknown as jest.Mocked<CacheService>;
    cacheService.del.mockResolvedValue();
    cacheService.getOrSet.mockImplementation(async (_key, fetchFn) => fetchFn());

    service = new MedicamentosService(repository, logger, authHelper, cacheService);
  });

  it('deve validar ownership e usar cache no findByPropriedade', async () => {
    repository.findByPropriedade.mockResolvedValue([{ idMedicacao: 'm1' }] as any);

    const data = await service.findByPropriedade('prop-1', 'user-1');

    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('user-1', 'prop-1');
    expect(cacheService.getOrSet).toHaveBeenCalled();
    expect(data).toHaveLength(1);
  });

  it('deve criar medicação com método tipado e invalidar cache da propriedade', async () => {
    const dto: CreateMedicacaoDto = {
      idPropriedade: 'prop-1',
      tipoTratamento: TipoTratamentoMedicacao.VACINACAO,
      medicacao: 'Brucelose',
      descricao: 'Dose anual',
    };

    repository.createFromDto.mockResolvedValue({ idMedicacao: 'm1', idPropriedade: 'prop-1' } as any);

    await service.create(dto, { sub: 'auth-1' });

    expect(repository.createFromDto).toHaveBeenCalledWith(dto);
    expect(cacheService.del).toHaveBeenCalledWith('medicacoes:propriedade:prop-1');
  });

  it('valida as duas propriedades ao transferir uma medicação', async () => {
    repository.findById.mockResolvedValue({ idMedicacao: 'm1', idPropriedade: 'prop-old' } as any);
    repository.updateFromDto.mockResolvedValue({ idMedicacao: 'm1', idPropriedade: 'prop-new' } as any);

    await service.update('m1', { idPropriedade: 'prop-new' }, { sub: 'auth-1' });
    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('user-1', 'prop-old');
    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('user-1', 'prop-new');
    expect(repository.updateFromDto).toHaveBeenCalledWith('m1', { idPropriedade: 'prop-new' });
  });

  it('impede transferência de medicação vinculada a registros sanitários', async () => {
    repository.findById.mockResolvedValue({ idMedicacao: 'm1', idPropriedade: 'prop-old' } as any);
    repository.possuiRegistrosSanitarios.mockResolvedValue(true);
    await expect(service.update('m1', { idPropriedade: 'prop-new' }, { sub: 'auth-1' })).rejects.toThrow();
    expect(repository.updateFromDto).not.toHaveBeenCalled();
  });

  it('deve usar busca incluindo removidos no restore', async () => {
    repository.findByIdIncludingDeleted.mockResolvedValue({
      idMedicacao: 'm1',
      idPropriedade: 'prop-1',
      deletedAt: '2026-04-14T10:00:00.000Z',
    } as any);
    repository.restore.mockResolvedValue({ idMedicacao: 'm1', deletedAt: null } as any);

    await service.restore('m1', { sub: 'auth-1' });

    expect(repository.findByIdIncludingDeleted).toHaveBeenCalledWith('m1');
    expect(repository.restore).toHaveBeenCalledWith('m1');
  });
  it('não lista medicações de propriedades alheias, inclusive removidas', async () => {
    repository.findAll.mockResolvedValue([] as any);
    repository.findAllWithDeleted.mockResolvedValue([] as any);
    await service.findAll({ sub: 'auth-1' });
    await service.findAllWithDeleted({ sub: 'auth-1' });
    expect(repository.findAll).toHaveBeenCalledWith(['prop-1']);
    expect(repository.findAllWithDeleted).toHaveBeenCalledWith(['prop-1']);
  });

  it.each(['findOne', 'remove', 'restore', 'update'] as const)('nega %s para medicação de outra propriedade', async (acao) => {
    repository.findById.mockResolvedValue({ idMedicacao: 'm2', idPropriedade: 'prop-2' } as any);
    repository.findByIdIncludingDeleted.mockResolvedValue({ idMedicacao: 'm2', idPropriedade: 'prop-2', deletedAt: '2026-01-01' } as any);
    authHelper.validatePropriedadeAccess.mockRejectedValue(new Error('acesso negado'));
    const user = { sub: 'auth-1' };
    const operation = acao === 'update' ? service.update('m2', { medicacao: 'Outra' }, user) : service[acao]('m2', user);
    await expect(operation).rejects.toThrow('acesso negado');
    expect(repository.updateFromDto).not.toHaveBeenCalled();
    expect(repository.softDelete).not.toHaveBeenCalled();
    expect(repository.restore).not.toHaveBeenCalled();
  });

  it('nega cadastro em propriedade alheia', async () => {
    authHelper.validatePropriedadeAccess.mockRejectedValue(new Error('acesso negado'));
    await expect(service.create({ idPropriedade: 'prop-2' } as any, { sub: 'auth-1' })).rejects.toThrow('acesso negado');
    expect(repository.createFromDto).not.toHaveBeenCalled();
  });

  it('rejeita remoção da propriedade no update', async () => {
    repository.findById.mockResolvedValue({ idMedicacao: 'm1', idPropriedade: 'prop-1' } as any);
    await expect(service.update('m1', { idPropriedade: null } as any, { sub: 'auth-1' })).rejects.toThrow();
    expect(repository.updateFromDto).not.toHaveBeenCalled();
  });

});
