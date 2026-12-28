import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { CacheService } from '../../../core/cache/cache.service';
import { DatabaseService } from '../../../core/database/database.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { AlertasService } from '../../alerta/alerta.service';
import { CoberturaRepositoryDrizzle } from './repositories';
import { CoberturaService } from './cobertura.service';
import { CoberturaValidatorDrizzle } from './validators/cobertura.validator.drizzle';

describe('CoberturaService', () => {
  let service: CoberturaService;
  let authHelper: jest.Mocked<AuthHelperService>;
  let coberturaRepo: jest.Mocked<CoberturaRepositoryDrizzle>;
  let buscarAnimal: jest.Mock<any>;
  let buscarMaterial: jest.Mock<any>;

  const user = { email: 'cobertura@example.com' };

  beforeEach(() => {
    buscarAnimal = jest.fn<any>();
    buscarMaterial = jest.fn<any>();
    const databaseService = {
      db: { query: { bufalo: { findFirst: buscarAnimal }, materialgenetico: { findFirst: buscarMaterial } } },
    } as unknown as jest.Mocked<DatabaseService>;

    authHelper = {
      getUserId: jest.fn(),
      validatePropriedadeAccess: jest.fn(),
      getUserPropriedades: jest.fn(),
    } as unknown as jest.Mocked<AuthHelperService>;

    const logger = {
      log: jest.fn(),
      debug: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      verbose: jest.fn(),
      logApiRequest: jest.fn(),
      logDatabaseOperation: jest.fn(),
      logError: jest.fn(),
      logImportacao: jest.fn(),
    } as unknown as jest.Mocked<LoggerService>;

    const alertasService = {
      createIfNotExists: jest.fn(),
    } as unknown as jest.Mocked<AlertasService>;

    const validator = {
      validarAnimalAtivo: jest.fn(),
      validarGestacaoDuplicada: jest.fn(),
      validarIdadeMinimaReproducao: jest.fn(),
      validarIdadeMaximaReproducao: jest.fn(),
      validarIntervaloEntrePartos: jest.fn(),
      validarIntervaloUsoMacho: jest.fn(),
    } as unknown as jest.Mocked<CoberturaValidatorDrizzle>;

    coberturaRepo = {
      findByPropriedades: jest.fn(),
      findByPropriedade: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      registrarParto: jest.fn(),
    } as unknown as jest.Mocked<CoberturaRepositoryDrizzle>;

    const cacheService = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      reset: jest.fn(),
    } as unknown as jest.Mocked<CacheService>;

    service = new CoberturaService(databaseService, authHelper, logger, alertasService, validator, coberturaRepo, cacheService);

    authHelper.getUserId.mockResolvedValue('usr-1');
    authHelper.getUserPropriedades.mockResolvedValue(['prop-1']);
    authHelper.validatePropriedadeAccess.mockResolvedValue();
  });

  it('deve filtrar findAll por propriedades do usuário autenticado', async () => {
    coberturaRepo.findByPropriedades.mockResolvedValue({
      data: [],
      total: 0,
    } as any);

    const result = await service.findAll({ page: 1, limit: 10 }, user);

    expect(authHelper.getUserId).toHaveBeenCalledWith(user);
    expect(authHelper.getUserPropriedades).toHaveBeenCalledWith('usr-1');
    expect(coberturaRepo.findByPropriedades).toHaveBeenCalledWith(['prop-1'], 0, 10);
    expect(result.meta.total).toBe(0);
  });

  it('deve validar ownership em findByPropriedade', async () => {
    coberturaRepo.findByPropriedade.mockResolvedValue({
      data: [],
      total: 0,
    } as any);

    await service.findByPropriedade('prop-1', { page: 1, limit: 10 }, user);

    expect(authHelper.getUserId).toHaveBeenCalledWith(user);
    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('usr-1', 'prop-1');
    expect(coberturaRepo.findByPropriedade).toHaveBeenCalledWith('prop-1', 0, 10);
  });

  it('deve propagar erro quando usuário não tiver acesso à propriedade', async () => {
    authHelper.validatePropriedadeAccess.mockRejectedValue(new NotFoundException('Sem acesso'));

    await expect(service.findByPropriedade('prop-1', { page: 1, limit: 10 }, user)).rejects.toThrow(NotFoundException);
    expect(coberturaRepo.findByPropriedade).not.toHaveBeenCalled();
  });

  it.each([
    ['macho', { sexo: 'M', idPropriedade: 'prop-1' }],
    ['de outra propriedade', { sexo: 'F', idPropriedade: 'prop-2' }],
    ['inexistente', undefined],
  ])('rejeita receptora %s na criação', async (_descricao, animal) => {
    buscarAnimal.mockResolvedValue(animal);
    await expect(service.create({ idBufala: 'animal', idPropriedade: 'prop-1', dtEvento: '2025-01-01', tipoInseminacao: 'IA', idSemen: 'material' }, user)).rejects.toBeInstanceOf(BadRequestException);
    expect(coberturaRepo.create).not.toHaveBeenCalled();
  });

  it('rejeita alteração para receptora de outra propriedade', async () => {
    coberturaRepo.findById.mockResolvedValue({ idBufala: 'antiga', idPropriedade: 'prop-1' } as any);
    buscarAnimal.mockResolvedValue({ sexo: 'F', idPropriedade: 'prop-2' });
    await expect(service.update('cobertura', { idBufala: 'outra' }, user)).rejects.toBeInstanceOf(BadRequestException);
    expect(coberturaRepo.update).not.toHaveBeenCalled();
  });

  it('rejeita parto de receptora inválida antes de modificar a cobertura', async () => {
    coberturaRepo.findById.mockResolvedValue({ idBufala: 'animal', idPropriedade: 'prop-1', status: 'Confirmada' } as any);
    buscarAnimal.mockResolvedValue({ sexo: 'M', idPropriedade: 'prop-1' });
    await expect(service.registrarParto('cobertura', { tipo_parto: 'Normal', dt_parto: '2025-01-01' }, user)).rejects.toBeInstanceOf(BadRequestException);
    expect(coberturaRepo.update).not.toHaveBeenCalled();
  });

  it('registra parto normal com ciclo e previsão de secagem', async () => {
    coberturaRepo.findById.mockResolvedValue({ idBufala: 'animal', idPropriedade: 'prop-1', status: 'Confirmada' } as any);
    buscarAnimal.mockResolvedValueOnce({ sexo: 'F', idPropriedade: 'prop-1' }).mockResolvedValueOnce(null);
    coberturaRepo.registrarParto.mockResolvedValue({ cobertura: { status: 'Concluída' }, cicloLactacao: { idCicloLactacao: 'ciclo' } } as any);
    await service.registrarParto('cobertura', { tipo_parto: 'Normal', dt_parto: '2025-01-01', padrao_dias_lactacao: 305 }, user);
    expect(coberturaRepo.registrarParto).toHaveBeenCalledWith('cobertura', 'Normal', expect.objectContaining({ idBufala: 'animal', dtSecagemPrevista: '2025-11-02', status: 'Em Lactação' }));
  });

  it('registra aborto sem criar ciclo de lactação', async () => {
    coberturaRepo.findById.mockResolvedValue({ idBufala: 'animal', idPropriedade: 'prop-1', status: 'Confirmada' } as any);
    buscarAnimal.mockResolvedValue({ sexo: 'F', idPropriedade: 'prop-1' });
    coberturaRepo.registrarParto.mockResolvedValue({ cobertura: { status: 'Concluída' }, cicloLactacao: null } as any);
    await service.registrarParto('cobertura', { tipo_parto: 'Aborto', dt_parto: '2025-01-01' }, user);
    expect(coberturaRepo.registrarParto).toHaveBeenCalledWith('cobertura', 'Aborto', null);
  });

  it.each([
    { tipoInseminacao: 'Monta Natural', idBufalo: 'macho' },
    { tipoInseminacao: 'IA', idSemen: 'semen' },
    { tipoInseminacao: 'TE', idSemen: 'embriao' },
  ])('rejeita vínculos entre fazendas na criação e edição por $tipoInseminacao', async (vinculos) => {
    authHelper.getUserPropriedades.mockResolvedValue(['prop-1', 'prop-2']);
    const local = { sexo: 'F', idPropriedade: 'prop-1' };
    const externo = { sexo: vinculos.idBufalo ? 'M' : 'F', idPropriedade: 'prop-2' };
    buscarAnimal.mockResolvedValueOnce(local).mockResolvedValueOnce(externo);
    buscarMaterial.mockResolvedValue(vinculos.tipoInseminacao === 'TE'
      ? { tipo: 'Embrião', idPropriedade: 'prop-1', idBufaloOrigem: 'doadora-externa' }
      : { tipo: 'Sêmen', idPropriedade: 'prop-2' });

    const dto = { ...vinculos, idBufala: 'receptora', idPropriedade: 'prop-1', dtEvento: '2026-01-01' };
    await expect(service.create(dto, user)).rejects.toThrow(BadRequestException);
    expect(coberturaRepo.create).not.toHaveBeenCalled();

    buscarAnimal.mockReset().mockResolvedValueOnce(local).mockResolvedValueOnce(externo);
    coberturaRepo.findById.mockResolvedValue({ idBufala: 'receptora', idPropriedade: 'prop-1', tipoInseminacao: vinculos.tipoInseminacao } as any);
    await expect(service.update('cobertura', vinculos.idBufalo ? { idBufalo: vinculos.idBufalo } : { idSemen: vinculos.idSemen }, user))
      .rejects.toThrow(BadRequestException);
    expect(coberturaRepo.update).not.toHaveBeenCalled();
  });

  it('armazena o embrião de TE no campo de material e usa a doadora apenas na validação', async () => {
    buscarAnimal.mockResolvedValue({ sexo: 'F', idPropriedade: 'prop-1' });
    buscarMaterial.mockResolvedValue({ tipo: 'Embrião', idPropriedade: 'prop-1', idBufaloOrigem: 'doadora' });
    coberturaRepo.create.mockResolvedValue({ idReproducao: 'nova' } as any);
    await service.create({ idBufala: 'receptora', idPropriedade: 'prop-1', tipoInseminacao: 'TE', idSemen: 'embriao', dtEvento: '2026-01-01' }, user);
    expect(coberturaRepo.create).toHaveBeenCalledWith(expect.objectContaining({ idSemen: 'embriao' }));
    expect(coberturaRepo.create.mock.calls[0][0]).not.toHaveProperty('idDoadora');
  });
});
