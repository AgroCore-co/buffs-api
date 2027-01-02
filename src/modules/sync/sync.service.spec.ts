import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { DashboardService } from '../dashboard/dashboard.service';
import { AuthHelperService } from '../../core/services/auth-helper.service';
import {
  SyncAlertasRepository,
  SyncBufalosRepository,
  SyncCiclosLactacaoRepository,
  SyncEventosSanitariosRepository,
  SyncGruposRepository,
  SyncLotesRepository,
  SyncMaterialGeneticoRepository,
  SyncMedicacoesRepository,
  SyncOrdenhaRepository,
  SyncPesagensRepository,
  SyncRacasRepository,
  SyncRepository,
  SyncReproducaoRepository,
} from './repositories';
import { SyncPaginationDto } from './dto';
import { SyncService } from './sync.service';

describe('SyncService', () => {
  let service: SyncService;
  let repository: jest.Mocked<SyncRepository>;
  let authHelper: jest.Mocked<AuthHelperService>;
  let dashboardService: jest.Mocked<DashboardService>;
  let syncBufalosRepository: jest.Mocked<SyncBufalosRepository>;
  let syncCiclosLactacaoRepository: jest.Mocked<SyncCiclosLactacaoRepository>;
  let syncEventosSanitariosRepository: jest.Mocked<SyncEventosSanitariosRepository>;
  let syncReproducaoRepository: jest.Mocked<SyncReproducaoRepository>;
  let syncOrdenhaRepository: jest.Mocked<SyncOrdenhaRepository>;
  let syncPesagensRepository: jest.Mocked<SyncPesagensRepository>;
  let syncGruposRepository: jest.Mocked<SyncGruposRepository>;
  let syncLotesRepository: jest.Mocked<SyncLotesRepository>;
  let syncAlertasRepository: jest.Mocked<SyncAlertasRepository>;
  let syncRacasRepository: jest.Mocked<SyncRacasRepository>;
  let syncMaterialGeneticoRepository: jest.Mocked<SyncMaterialGeneticoRepository>;
  let syncMedicacoesRepository: jest.Mocked<SyncMedicacoesRepository>;

  const user = { email: 'sync@example.com', sub: 'conta-sync' };
  const idPropriedade = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

  beforeEach(() => {
    repository = {
      listBufalosByPropriedade: jest.fn(),
      listLactacaoByPropriedade: jest.fn(),
      listGruposByPropriedade: jest.fn(),
      listRacas: jest.fn(),
      listDadosZootecnicosByPropriedade: jest.fn(),
      listMedicamentosByPropriedade: jest.fn(),
      listDadosSanitariosByPropriedade: jest.fn(),
      listAlertasByPropriedade: jest.fn(),
      listCoberturasByPropriedade: jest.fn(),
      listMaterialGeneticoByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncRepository>;

    authHelper = {
      getUserId: jest.fn(),
      validatePropriedadeAccess: jest.fn(),
    } as unknown as jest.Mocked<AuthHelperService>;

    dashboardService = {
      getLactacaoMetricas: jest.fn(),
      getProducaoMensal: jest.fn(),
      getReproducaoMetricas: jest.fn(),
      getStats: jest.fn(),
    } as unknown as jest.Mocked<DashboardService>;

    syncBufalosRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncBufalosRepository>;

    syncCiclosLactacaoRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncCiclosLactacaoRepository>;

    syncEventosSanitariosRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncEventosSanitariosRepository>;

    syncReproducaoRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncReproducaoRepository>;

    syncOrdenhaRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncOrdenhaRepository>;

    syncPesagensRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncPesagensRepository>;

    syncGruposRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncGruposRepository>;

    syncLotesRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncLotesRepository>;

    syncAlertasRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncAlertasRepository>;

    syncRacasRepository = {
      findAll: jest.fn(),
    } as unknown as jest.Mocked<SyncRacasRepository>;

    syncMaterialGeneticoRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncMaterialGeneticoRepository>;

    syncMedicacoesRepository = {
      findByPropriedade: jest.fn(),
    } as unknown as jest.Mocked<SyncMedicacoesRepository>;

    service = new SyncService(
      repository,
      authHelper,
      dashboardService,
      syncBufalosRepository,
      syncCiclosLactacaoRepository,
      syncEventosSanitariosRepository,
      syncReproducaoRepository,
      syncOrdenhaRepository,
      syncPesagensRepository,
      syncGruposRepository,
      syncLotesRepository,
      syncAlertasRepository,
      syncRacasRepository,
      syncMaterialGeneticoRepository,
      syncMedicacoesRepository,
    );

    authHelper.getUserId.mockResolvedValue('user-123');
    authHelper.validatePropriedadeAccess.mockResolvedValue();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('deve sincronizar bufalos com contrato padrao e aliases', async () => {
    repository.listBufalosByPropriedade.mockResolvedValue({
      data: [
        {
          idBufalo: 'buf-1',
          nome: 'Bufalo 1',
          updatedAt: '2026-04-08T09:00:00.000Z',
          deletedAt: null,
        },
      ],
      total: 1,
      updatedAt: '2026-04-08T09:00:00.000Z',
    });

    const query: SyncPaginationDto = { page: 1, limit: 200 };
    const response = await service.syncBufalos(idPropriedade, user, query);

    expect(authHelper.getUserId).toHaveBeenCalledWith(user);
    expect(authHelper.validatePropriedadeAccess).toHaveBeenCalledWith('user-123', idPropriedade);
    expect(repository.listBufalosByPropriedade).toHaveBeenCalledWith(idPropriedade, 200, 0);

    expect(response.meta.page).toBe(1);
    expect(response.meta.limit).toBe(200);
    expect(response.meta.total).toBe(1);
    expect(response.meta.updated_at).toBe('2026-04-08T09:00:00.000Z');
    expect(response.meta.synced_at).toBeDefined();

    expect(response.data).toHaveLength(1);
    expect(response.data[0]).toMatchObject({
      id: 'buf-1',
      idBufalo: 'buf-1',
      updated_at: '2026-04-08T09:00:00.000Z',
      deleted_at: null,
    });
  });

  it('deve limitar paginação para 200 quando limit vier acima do maximo', async () => {
    repository.listBufalosByPropriedade.mockResolvedValue({
      data: [],
      total: 0,
      updatedAt: null,
    });

    const query: SyncPaginationDto = { page: 2, limit: 999 };
    const response = await service.syncBufalos(idPropriedade, user, query);

    expect(repository.listBufalosByPropriedade).toHaveBeenCalledWith(idPropriedade, 200, 200);
    expect(response.meta.page).toBe(2);
    expect(response.meta.limit).toBe(200);
    expect(response.meta.total).toBe(0);
    expect(response.meta.updated_at).toBe(response.meta.synced_at);
  });

  it('deve bloquear sync quando usuario nao tiver acesso a propriedade', async () => {
    authHelper.validatePropriedadeAccess.mockRejectedValue(new NotFoundException('Sem acesso'));

    await expect(service.syncBufalos(idPropriedade, user, { page: 1, limit: 10 })).rejects.toThrow(NotFoundException);
    expect(repository.listBufalosByPropriedade).not.toHaveBeenCalled();
  });

  it('revalida o mesmo usuário depois da revogação nas duas formas de sincronização', async () => {
    repository.listBufalosByPropriedade.mockResolvedValue({ data: [], total: 0, updatedAt: null });
    syncBufalosRepository.findByPropriedade.mockResolvedValue([]);
    await service.syncBufalos(idPropriedade, user, {});
    await service.getBufalos(idPropriedade, user, '2026-02-01');
    authHelper.validatePropriedadeAccess.mockRejectedValue(new NotFoundException('Vínculo revogado'));

    await expect(service.syncBufalos(idPropriedade, user, {})).rejects.toThrow(NotFoundException);
    await expect(service.getBufalos(idPropriedade, user, '2026-02-01')).rejects.toThrow(NotFoundException);
    expect(repository.listBufalosByPropriedade).toHaveBeenCalledTimes(1);
    expect(syncBufalosRepository.findByPropriedade).toHaveBeenCalledTimes(1);
  });

  it('rejeita updated_at inválido antes de consultar a sincronização', async () => {
    await expect(service.getBufalos(idPropriedade, user, 'não é uma data')).rejects.toMatchObject({ status: 400 });
    expect(syncBufalosRepository.findByPropriedade).not.toHaveBeenCalled();
  });

  it('deve sincronizar dashboard com pacote unico e total igual a 1', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-04-08T10:00:00.000Z'));

    dashboardService.getStats.mockResolvedValue({
      qtd_macho_ativos: 1,
      qtd_femeas_ativas: 2,
      qtd_bufalos_registradas: 3,
      qtd_bufalos_bezerro: 0,
      qtd_bufalos_novilha: 1,
      qtd_bufalos_vaca: 1,
      qtd_bufalos_touro: 1,
      qtd_bufalas_lactando: 1,
      qtd_lotes: 1,
      qtd_usuarios: 1,
      bufalosPorRaca: [],
    });

    const response = await service.syncDashboard(idPropriedade, user, { page: 1, limit: 200 });

    expect(dashboardService.getStats).toHaveBeenCalledWith(idPropriedade);
    expect(response.meta).toEqual({
      page: 1,
      limit: 200,
      total: 1,
      updated_at: '2026-04-08T10:00:00.000Z',
      synced_at: '2026-04-08T10:00:00.000Z',
    });
    expect(response.data).toHaveLength(1);
    expect(response.data[0]).toMatchObject({
      id: `dashboard-stats-${idPropriedade}`,
      updated_at: '2026-04-08T10:00:00.000Z',
      deleted_at: null,
    });
  });

  it('deve usar ano atual ao sincronizar dashboard de lactacao', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-04-08T15:30:00.000Z'));

    dashboardService.getLactacaoMetricas.mockResolvedValue({
      ano: 2026,
      media_rebanho_ano: 0,
      ciclos: [],
    });

    await service.syncDashboardLactacao(idPropriedade, user, { page: 1, limit: 200 });

    expect(dashboardService.getLactacaoMetricas).toHaveBeenCalledWith(idPropriedade, 2026, user.sub);
  });
});
