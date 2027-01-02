import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { LoggerService } from '../../../core/logger/logger.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { AlertasService } from '../../alerta/alerta.service';
import { BufaloRepositoryDrizzle } from '../../rebanho/bufalo/repositories/bufalo.repository.drizzle';
import { LactacaoRepositoryDrizzle } from '../lactacao/repositories';
import { OrdenhaRepositoryDrizzle } from './repositories';
import { OrdenhaService } from './ordenha.service';
import { CreateDadosLactacaoDto } from './dto/create-ordenha.dto';
import { OrdenhaController } from './ordenha.controller';

describe('OrdenhaService', () => {
  let service: OrdenhaService;
  let repository: jest.Mocked<OrdenhaRepositoryDrizzle>;
  let authHelper: jest.Mocked<AuthHelperService>;

  const analise = { niveis: jest.fn<any>().mockResolvedValue({
    ciclo: () => undefined, referencia: () => undefined,
  }) } as any;

  beforeEach(() => {
    repository = {
      buscarPorId: jest.fn(),
      listarTodos: jest.fn(),
      atualizar: jest.fn(),
    } as unknown as jest.Mocked<OrdenhaRepositoryDrizzle>;

    authHelper = {
      getUserId: jest.fn(),
      getUserPropriedades: jest.fn(),
      validatePropriedadeAccess: jest.fn(),
    } as unknown as jest.Mocked<AuthHelperService>;

    const bufaloRepo = {} as BufaloRepositoryDrizzle;
    const cicloRepo = {} as LactacaoRepositoryDrizzle;
    const alertasService = {} as AlertasService;

    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
      logError: jest.fn(),
    } as unknown as LoggerService;

    service = new OrdenhaService(repository, authHelper, bufaloRepo, cicloRepo, alertasService, logger, analise);

    authHelper.getUserId.mockResolvedValue('user-ordenha');
    authHelper.getUserPropriedades.mockResolvedValue(['prop-1']);
    authHelper.validatePropriedadeAccess.mockResolvedValue();
  });

  it('deve retornar NotFound quando registro não existir (sem mensagem de ownership)', async () => {
    repository.buscarPorId.mockResolvedValue(null as any);

    await expect(service.findOne('lact-1', { email: 'a@a.com' })).rejects.toThrow(NotFoundException);
    expect(authHelper.validatePropriedadeAccess).not.toHaveBeenCalled();
  });

  it('deve validar acesso à propriedade quando registro existir', async () => {
    repository.buscarPorId.mockResolvedValue({
      idLact: 'lact-1',
      idPropriedade: 'prop-1',
      dtOrdenha: '2026-04-13T10:00:00.000Z',
    } as any);

    await service.findOne('lact-1', { email: 'a@a.com' });

    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('user-ordenha', 'prop-1');
  });

  it('deve manter contrato paginado em findAll', async () => {
    repository.listarTodos.mockResolvedValue({
      registros: [
        {
          idLact: 'lact-1',
          dtOrdenha: '2026-04-13T10:00:00.000Z',
        },
      ],
      total: 1,
    } as any);

    const response = await service.findAll(2, 5, { sub: 'auth-1' });

    expect(repository.listarTodos).toHaveBeenCalledWith(2, 5, ['prop-1']);

    expect(response).toHaveProperty('data');
    expect(response).toHaveProperty('meta');
    expect(response.meta).toMatchObject({
      page: 2,
      limit: 5,
      total: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPrevPage: true,
    });
  });

  it('consulta apenas as propriedades da identidade atual', async () => {
    repository.listarTodos.mockResolvedValue({ registros: [], total: 0 } as any);
    authHelper.getUserPropriedades.mockResolvedValueOnce(['prop-a']).mockResolvedValueOnce(['prop-b']);
    await service.findAll(1, 10, { sub: 'usuario-a' });
    await service.findAll(1, 10, { sub: 'usuario-b' });
    expect(repository.listarTodos).toHaveBeenNthCalledWith(1, 1, 10, ['prop-a']);
    expect(repository.listarTodos).toHaveBeenNthCalledWith(2, 1, 10, ['prop-b']);
  });

  it('não apresenta macho com ciclo ativo entre fêmeas em lactação', async () => {
    const ciclos = {
      listarPorPropriedade: jest.fn<any>().mockResolvedValue({ registros: [{ idBufala: 'macho', idCicloLactacao: 'ciclo', status: 'Em Lactação' }] }),
      contarPorBufalas: jest.fn<any>().mockResolvedValue(new Map()),
    };
    const animais = { findActiveByIdsWithDetails: jest.fn<any>().mockResolvedValue([{ idBufalo: 'macho', sexo: 'M' }]) };
    (repository as any).obterEstatisticasPorCiclos = jest.fn<any>().mockResolvedValue(new Map());
    const logger = { log: jest.fn(), warn: jest.fn(), logError: jest.fn() };
    const sut = new OrdenhaService(repository, authHelper, animais as any, ciclos as any, {} as any, logger as any, analise);

    await expect(sut.findFemeasEmLactacao('prop-1', {})).resolves.toEqual([]);
  });

  it('valida e grava ordenha para ciclo existente com UUID v5', async () => {
    const idCiclo = '00e5e8a5-4aaf-5d32-a50f-ba69be274552';
    const idBufala = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
    const payload = { idBufala, idPropriedade: idBufala, idCicloLactacao: idCiclo, qtOrdenha: 6.9, periodo: 'T', dtOrdenha: '2025-12-22T10:00:00Z' };
    const pipe = new ValidationPipe({ transform: true });
    const dto = await pipe.transform(payload, { type: 'body', metatype: CreateDadosLactacaoDto });
    const ciclos = { buscarPorId: jest.fn<any>().mockResolvedValue({ idBufala, idPropriedade: idBufala, status: 'Em Lactação' }) };
    const animais = { findById: jest.fn<any>().mockResolvedValue({ idBufalo: idBufala, idPropriedade: idBufala }) };
    (repository as any).criar = jest.fn<any>().mockResolvedValue({ idLact: 'nova', idCicloLactacao: idCiclo });
    const logger = { log: jest.fn(), warn: jest.fn(), logError: jest.fn(), logApiRequest: jest.fn() };
    const sut = new OrdenhaService(repository, authHelper, animais as any, ciclos as any, {} as any, logger as any, analise);
    const controller = new OrdenhaController(sut, logger as any);
    await expect(controller.create(dto, {})).resolves.toMatchObject({ idCicloLactacao: idCiclo });
    expect(repository.criar).toHaveBeenCalledWith(expect.objectContaining({ idCicloLactacao: idCiclo }), 'user-ordenha');
    await expect(pipe.transform({ ...payload, idCicloLactacao: 'abc' }, { type: 'body', metatype: CreateDadosLactacaoDto })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('impede transferir a ordenha e vincular búfala, ciclo ou propriedade incompatíveis', async () => {
    repository.buscarPorId.mockResolvedValue({ idPropriedade: 'prop-1', idBufala: 'animal-1', idCicloLactacao: 'ciclo-1' } as any);
    const animais = {
      findById: jest.fn<(id: string) => Promise<unknown>>(async (id) => ({
        idPropriedade: id === 'animal-1' ? 'prop-1' : 'prop-2',
      })),
    };
    const ciclos = {
      buscarPorId: jest.fn<(id: string) => Promise<unknown>>(async (id) => ({
        idBufala: id === 'ciclo-outro-animal' ? 'animal-2' : 'animal-1',
        idPropriedade: id === 'ciclo-outra-fazenda' ? 'prop-2' : 'prop-1',
        status: 'Em Lactação',
      })),
    };
    const logger = { log: jest.fn(), warn: jest.fn(), logError: jest.fn() };
    const sut = new OrdenhaService(repository, authHelper, animais as any, ciclos as any, {} as any, logger as any, analise);
    for (const patch of [
      { idPropriedade: 'prop-2' },
      { idBufala: 'animal-2' },
      { idCicloLactacao: 'ciclo-outra-fazenda' },
      { idCicloLactacao: 'ciclo-outro-animal' },
    ]) {
      await expect(sut.update('ordenha', patch, { sub: 'auth' })).rejects.toThrow(BadRequestException);
    }
    expect(repository.atualizar).not.toHaveBeenCalled();
    repository.atualizar.mockResolvedValue({ idLact: 'ordenha' } as any);
    await expect(sut.update('ordenha', { qtOrdenha: 10 }, { sub: 'auth' })).resolves.toMatchObject({ idLact: 'ordenha' });
  });
});
