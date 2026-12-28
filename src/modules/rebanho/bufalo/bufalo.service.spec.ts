import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BufaloService } from './bufalo.service';
import { BufaloRepositoryDrizzle } from './repositories/bufalo.repository.drizzle';
import { UsuarioPropriedadeRepositoryDrizzle } from './repositories/usuario-propriedade.repository.drizzle';
import { BufaloMaturidadeService } from './services/bufalo-maturidade.service';
import { BufaloCategoriaService } from './services/bufalo-categoria.service';
import { BufaloFiltrosService } from './services/bufalo-filtros.service';
import { GenealogiaService } from '../../reproducao/genealogia/genealogia.service';
import { CacheService } from '../../../core/cache/cache.service';
import { LoggerService } from '../../../core/logger/logger.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';

describe('BufaloService', () => {
  let service: BufaloService;
  let bufaloRepo: jest.Mocked<BufaloRepositoryDrizzle>;
  let usuarioPropriedadeRepo: jest.Mocked<UsuarioPropriedadeRepositoryDrizzle>;
  let cacheService: jest.Mocked<CacheService>;
  let authHelper: jest.Mocked<AuthHelperService>;
  let filtrosService: jest.Mocked<BufaloFiltrosService>;

  const mockUser = { email: 'test@example.com' };
  const mockUserId = 'user-123';
  const mockPropriedadeId = 'prop-123';

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BufaloService,
        {
          provide: BufaloRepositoryDrizzle,
          useValue: {
            findById: jest.fn(),
            findByIdIncludingDeleted: jest.fn(),
            findChildrenIds: jest.fn(),
            findActiveByIds: jest.fn(),
            animaisNaPropriedade: jest.fn(),
            materiaisNaPropriedade: jest.fn(),
            alterarGrupoEmLote: jest.fn(),
            findWithFilters: jest.fn(),
            countWithFilters: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
          },
        },
        {
          provide: UsuarioPropriedadeRepositoryDrizzle,
          useValue: {
            buscarUsuarioPorEmail: jest.fn(),
            buscarPropriedadesComoDono: jest.fn(),
            buscarPropriedadesComoFuncionario: jest.fn(),
            buscarPropriedadePorId: jest.fn(),
            buscarGrupoPorId: jest.fn(),
          },
        },
        {
          provide: GenealogiaService,
          useValue: {
            construirArvoreGenealogica: jest.fn(),
            construirArvoreParaCategoria: jest.fn(),
            construirArvoreParaCategoriaFromData: jest.fn(),
          },
        },
        {
          provide: BufaloMaturidadeService,
          useValue: {
            processarDadosMaturidade: jest.fn((data) => data),
            atualizarMaturidadeSeNecessario: jest.fn().mockResolvedValue(0),
          },
        },
        {
          provide: BufaloCategoriaService,
          useValue: {
            processarCategoriaABCB: jest.fn(),
          },
        },
        {
          provide: BufaloFiltrosService,
          useValue: {
            filtrarBufalos: jest.fn(),
            buscarPorId: jest.fn(),
          },
        },
        {
          provide: AuthHelperService,
          useValue: {
            getUserId: jest.fn(),
            getUserPropriedades: jest.fn(),
            invalidarCachePropriedades: jest.fn(),
            hasAccessToPropriedade: jest.fn(),
            validatePropriedadeAccess: jest.fn(),
          },
        },
        {
          provide: CacheService,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
            del: jest.fn(),
            reset: jest.fn(),
          },
        },
        {
          provide: LoggerService,
          useValue: {
            log: jest.fn(),
            warn: jest.fn(),
            logError: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<BufaloService>(BufaloService);
    bufaloRepo = module.get(BufaloRepositoryDrizzle);
    usuarioPropriedadeRepo = module.get(UsuarioPropriedadeRepositoryDrizzle);
    cacheService = module.get(CacheService);
    authHelper = module.get(AuthHelperService);
    filtrosService = module.get(BufaloFiltrosService);

    bufaloRepo.findByIdIncludingDeleted.mockImplementation((id: string) => bufaloRepo.findById(id));
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('Validação de Circularidade Genealógica', () => {
    beforeEach(() => {
      // Setup mocks para usuário e propriedade
      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue([mockPropriedadeId]);
      authHelper.validatePropriedadeAccess.mockResolvedValue();
      usuarioPropriedadeRepo.buscarUsuarioPorEmail.mockResolvedValue({ idUsuario: mockUserId });
      cacheService.get.mockResolvedValue([mockPropriedadeId]);
      usuarioPropriedadeRepo.buscarPropriedadePorId.mockResolvedValue({
        idPropriedade: mockPropriedadeId,
        pAbcb: false,
      });
    });

    it('deve rejeitar búfalo sendo pai de si mesmo', async () => {
      const createDto = {
        nome: 'Test',
        sexo: 'M',
        idPropriedade: mockPropriedadeId,
        idPai: 'bufalo-123', // Seria o mesmo ID após criação
        idMae: null,
      };

      // Mock do create para retornar o ID
      bufaloRepo.create.mockImplementation(async (data) => ({
        idBufalo: 'bufalo-123',
        ...data,
      }));

      // Na prática, a validação acontece antes do create
      // Vamos testar o método update que tem o ID
      bufaloRepo.findById.mockResolvedValue({
        idBufalo: 'bufalo-123',
        idPropriedade: mockPropriedadeId,
        idPai: null,
        idMae: null,
      });

      await expect(service.update('bufalo-123', { idPai: 'bufalo-123' }, mockUser)).rejects.toThrow(BadRequestException);
    });

    it('deve rejeitar búfalo sendo mãe de si mesmo', async () => {
      bufaloRepo.findById.mockResolvedValue({
        idBufalo: 'bufalo-123',
        idPropriedade: mockPropriedadeId,
        idPai: null,
        idMae: null,
      });

      await expect(service.update('bufalo-123', { idMae: 'bufalo-123' }, mockUser)).rejects.toThrow(BadRequestException);
    });

    it('deve rejeitar pai e mãe sendo o mesmo animal', async () => {
      const createDto = {
        nome: 'Test',
        sexo: 'M',
        idPropriedade: mockPropriedadeId,
        idPai: 'parent-123',
        idMae: 'parent-123', // Mesmo ID que o pai
      };

      bufaloRepo.create.mockResolvedValue({
        idBufalo: 'new-id',
        brinco: 'TEST-001',
        ...createDto,
      } as any);

      await expect(service.create(createDto as any, mockUser)).rejects.toThrow(BadRequestException);
    });

    it.each(['idPai', 'idMae'])('rejeita autorreferência em %s quando ID vem do cliente offline', async (campo) => {
      const id = '11111111-1111-4111-8111-111111111111';
      const dto = { id, nome: 'Cria', sexo: 'F', idPropriedade: mockPropriedadeId, [campo]: id };
      await expect(service.create(dto as any, mockUser)).rejects.toThrow(BadRequestException);
      expect(bufaloRepo.create).not.toHaveBeenCalled();
    });

    it('deve rejeitar pai que é descendente do búfalo', async () => {
      const bufaloId = 'bufalo-123';
      const descendenteId = 'descendente-456';

      bufaloRepo.findById.mockResolvedValue({
        idBufalo: bufaloId,
        idPropriedade: mockPropriedadeId,
        idPai: null,
        idMae: null,
      });

      // Mock: bufalo-123 tem filho descendente-456
      bufaloRepo.findChildrenIds.mockResolvedValue([descendenteId]);

      await expect(service.update(bufaloId, { idPai: descendenteId }, mockUser)).rejects.toThrow(BadRequestException);
    });

    it('deve rejeitar mãe que é descendente do búfalo', async () => {
      const bufaloId = 'bufalo-123';
      const descendenteId = 'descendente-456';

      bufaloRepo.findById.mockResolvedValue({
        idBufalo: bufaloId,
        idPropriedade: mockPropriedadeId,
        idPai: null,
        idMae: null,
      });

      bufaloRepo.findChildrenIds.mockResolvedValue([descendenteId]);

      await expect(service.update(bufaloId, { idMae: descendenteId }, mockUser)).rejects.toThrow(BadRequestException);
    });

    it('deve rejeitar neto como pai para evitar ciclo indireto', async () => {
      bufaloRepo.findById.mockResolvedValue({ idBufalo: 'avo', idPropriedade: mockPropriedadeId, idPai: null, idMae: null } as any);
      bufaloRepo.findChildrenIds.mockImplementation(async (id) => ({ avo: ['filho'], filho: ['neto'], neto: [] })[id] ?? []);
      await expect(service.update('avo', { idPai: 'neto' }, mockUser)).rejects.toThrow(BadRequestException);
      expect(bufaloRepo.update).not.toHaveBeenCalled();
    });

    it('deve aceitar genealogia válida', async () => {
      const createDto = {
        nome: 'Cria',
        sexo: 'F',
        idPropriedade: mockPropriedadeId,
        idPai: 'pai-123',
        idMae: 'mae-456',
      };

      bufaloRepo.findChildrenIds.mockResolvedValue([]); // Sem descendentes
      bufaloRepo.animaisNaPropriedade.mockResolvedValue([{ id: 'pai-123' }, { id: 'mae-456' }]);
      bufaloRepo.create.mockResolvedValue({
        idBufalo: 'new-bufalo',
        ...createDto,
      } as any);

      const result = await service.create(createDto as any, mockUser);

      expect(result).toBeDefined();
      expect(bufaloRepo.create).toHaveBeenCalled();
    });
  });

  describe('Batch Enrichment (N+1 Fix)', () => {
    it('deve buscar pais/mães em uma única query', async () => {
      const mockBufalos = [
        { idBufalo: '1', nome: 'Bufalo 1', idPai: 'pai-1', idMae: 'mae-1' },
        { idBufalo: '2', nome: 'Bufalo 2', idPai: 'pai-1', idMae: 'mae-2' },
        { idBufalo: '3', nome: 'Bufalo 3', idPai: 'pai-2', idMae: 'mae-1' },
      ];

      const mockParents = [
        { idBufalo: 'pai-1', idPropriedade: mockPropriedadeId, brinco: 'P001', nome: 'Pai 1' },
        { idBufalo: 'pai-2', idPropriedade: mockPropriedadeId, brinco: 'P002', nome: 'Pai 2' },
        { idBufalo: 'mae-1', idPropriedade: mockPropriedadeId, brinco: 'M001', nome: 'Mae 1' },
        { idBufalo: 'mae-2', idPropriedade: mockPropriedadeId, brinco: 'M002', nome: 'Mae 2' },
      ];

      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue([mockPropriedadeId]);

      filtrosService.filtrarBufalos.mockResolvedValue({
        data: mockBufalos,
        total: 3,
        offset: 0,
        limit: 10,
      });

      bufaloRepo.findActiveByIds.mockResolvedValue(mockParents);

      const result = await service.findAll(mockUser);

      // Deve ter chamado findActiveByIds UMA VEZ com 4 IDs únicos
      expect(bufaloRepo.findActiveByIds).toHaveBeenCalledTimes(1);
      expect(bufaloRepo.findActiveByIds).toHaveBeenCalledWith(expect.arrayContaining(['pai-1', 'mae-1', 'pai-2', 'mae-2']));

      // Resultado deve ter búfalos enriquecidos
      expect(result.data).toHaveLength(3);
    });

    it('deve lidar com búfalos sem pais', async () => {
      const mockBufalos = [{ idBufalo: '1', nome: 'Bufalo Sem Pais', idPai: null, idMae: null }];

      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue([mockPropriedadeId]);

      filtrosService.filtrarBufalos.mockResolvedValue({
        data: mockBufalos,
        total: 1,
        offset: 0,
        limit: 10,
      });

      bufaloRepo.findActiveByIds.mockResolvedValue([]);

      const result = await service.findAll(mockUser);

      // Não deve chamar findActiveByIds se não há pais
      expect(bufaloRepo.findActiveByIds).not.toHaveBeenCalled();
      expect(result.data).toHaveLength(1);
    });
  });

  describe('Cache de Propriedades', () => {
    it('deve buscar propriedades do usuário via authHelper', async () => {
      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue(['prop-1', 'prop-2']);

      filtrosService.filtrarBufalos.mockResolvedValue({ data: [], total: 0, offset: 0, limit: 10 });

      await service.findAll(mockUser);

      // Deve ter chamado getUserPropriedades do authHelper
      expect(authHelper.getUserPropriedades).toHaveBeenCalledWith(mockUserId);
      expect(filtrosService.filtrarBufalos).toHaveBeenCalled();
    });

    it('deve usar authHelper para buscar propriedades', async () => {
      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue(['prop-cached']);

      filtrosService.filtrarBufalos.mockResolvedValue({ data: [], total: 0, offset: 0, limit: 10 });

      await service.findAll(mockUser);

      // O authHelper gerencia o cache internamente
      expect(authHelper.getUserPropriedades).toHaveBeenCalledWith(mockUserId);
    });

    it('deve invalidar cache de propriedades', async () => {
      authHelper.invalidarCachePropriedades.mockResolvedValue();
      await service.invalidarCachePropriedades(mockUserId);

      expect(authHelper.invalidarCachePropriedades).toHaveBeenCalledWith(mockUserId);
    });
  });

  describe('Validação de Acesso', () => {
    it('deve rejeitar acesso a búfalo de outra propriedade', async () => {
      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue(['prop-allowed']);

      bufaloRepo.findById.mockResolvedValue({
        idBufalo: 'bufalo-123',
        idPropriedade: 'prop-forbidden', // Propriedade diferente
      });

      // Mock validatePropriedadeAccess para lançar NotFoundException
      authHelper.validatePropriedadeAccess.mockRejectedValue(new NotFoundException('Você não tem acesso a esta propriedade.'));

      await expect(service.findOne('bufalo-123', mockUser)).rejects.toThrow(NotFoundException);
    });

    it('deve permitir acesso a búfalo da mesma propriedade', async () => {
      authHelper.getUserId.mockResolvedValue(mockUserId);
      authHelper.getUserPropriedades.mockResolvedValue([mockPropriedadeId]);
      authHelper.validatePropriedadeAccess.mockResolvedValue(); // Acesso permitido

      bufaloRepo.findById.mockResolvedValue({
        idBufalo: 'bufalo-123',
        idPropriedade: mockPropriedadeId,
      });

      const result = await service.findOne('bufalo-123', mockUser);

      expect(result).toBeDefined();
      expect(result.idBufalo).toBe('bufalo-123');
    });
  });

  it('bloqueia mudança de propriedade pelo cadastro do búfalo', async () => {
    bufaloRepo.findById.mockResolvedValue({ idBufalo: 'bufalo-123', idPropriedade: mockPropriedadeId } as any);

    await expect(service.update('bufalo-123', { idPropriedade: 'outra-propriedade' }, mockUser)).rejects.toThrow(BadRequestException);
    expect(bufaloRepo.update).not.toHaveBeenCalled();
  });

  it.each([{ idGrupo: 'grupo-alheio' }, { idPai: 'pai-alheio' }, { id_mae_ovulo: 'material-alheio' }])(
    'rejeita referência externa no cadastro e na edição de búfalo', async (vinculo) => {
      bufaloRepo.findById.mockResolvedValue({ idBufalo: 'animal', idPropriedade: mockPropriedadeId } as any);
      bufaloRepo.findChildrenIds.mockResolvedValue([]);
      bufaloRepo.animaisNaPropriedade.mockResolvedValue([]);
      bufaloRepo.materiaisNaPropriedade.mockResolvedValue([]);
      await expect(service.create({ idPropriedade: mockPropriedadeId, ...vinculo } as any, mockUser)).rejects.toThrow(BadRequestException);
      await expect(service.update('animal', vinculo, mockUser)).rejects.toThrow(BadRequestException);
      expect(bufaloRepo.create).not.toHaveBeenCalled();
      expect(bufaloRepo.update).not.toHaveBeenCalled();
    },
  );

  it('usa a propriedade do grupo como escopo da alteração em lote e da listagem', async () => {
    authHelper.getUserPropriedades.mockResolvedValue([mockPropriedadeId, 'outra']);
    usuarioPropriedadeRepo.buscarGrupoPorId.mockResolvedValue({ idGrupo: 'grupo', idPropriedade: mockPropriedadeId });
    bufaloRepo.alterarGrupoEmLote.mockResolvedValue([]);
    filtrosService.filtrarBufalos.mockResolvedValue({ data: [], total: 0, offset: 0, limit: 10 });
    await service.updateGrupo({ idsBufalos: ['a', 'a', 'b'], idNovoGrupo: 'grupo' }, mockUser);
    expect(bufaloRepo.alterarGrupoEmLote).toHaveBeenCalledWith(['a', 'b'], 'grupo', mockPropriedadeId);
    await service.findByGrupo('grupo', mockUser);
    expect(filtrosService.filtrarBufalos).toHaveBeenCalledWith(expect.objectContaining({ idPropriedade: mockPropriedadeId }), expect.anything());
  });
});
