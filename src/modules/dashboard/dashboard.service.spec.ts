import { DashboardService } from './dashboard.service';

describe('DashboardService - produção mensal', () => {
  it('conta cada búfala em lactação apenas uma vez', async () => {
    const repo = {
      buscarBufalosComRaca: jest.fn().mockResolvedValue([]),
      buscarBufalasLactando: jest.fn().mockResolvedValue([{ idBufala: 'b' }, { idBufala: 'b' }]),
      contarLotes: jest.fn().mockResolvedValue(0),
      contarUsuarios: jest.fn().mockResolvedValue(0),
    };
    const service = new DashboardService(repo as any, { logError: jest.fn() } as any, {} as any);
    expect((await service.getStats('propriedade')).qtd_bufalas_lactando).toBe(1);
  });
  it('compara janeiro ao dezembro do ano anterior e mantém série de 12 meses', async () => {
    const buscar = jest.fn().mockImplementation(async (_prop, inicio) => inicio === '2024-12-01'
      ? [{ dtOrdenha: '2024-12-31T12:00:00Z', qtOrdenha: '100', idBufala: 'b' }]
      : [{ dtOrdenha: '2025-01-10T12:00:00Z', qtOrdenha: '150', idBufala: 'b' }]);
    const service = new DashboardService({ buscarOrdenhasPorPeriodo: buscar } as any, { logError: jest.fn() } as any, {} as any);
    const result = await service.getProducaoMensal('propriedade', 2025);
    expect(result.mes_atual_litros).toBe(150);
    expect(result.mes_anterior_litros).toBe(100);
    expect(result.variacao_percentual).toBe(50);
    expect(result.serie_historica).toHaveLength(12);
    expect(buscar).toHaveBeenCalledWith('propriedade', '2024-12-01', '2025-01-01');
    expect(buscar).toHaveBeenCalledWith('propriedade', '2025-01-01', '2026-01-01');
  });
});
