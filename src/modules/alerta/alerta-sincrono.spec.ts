import { AlertasService } from './alerta.service';
import { NichoAlerta, PrioridadeAlerta } from './dto/create-alerta.dto';

describe('criação síncrona de alerta', () => {
  it.each([undefined, PrioridadeAlerta.ALTA])('persiste a prioridade %s sem publicar evento', async (prioridade) => {
    const repo = { create: jest.fn().mockImplementation(async (input) => ({ data: { ...input, idAlerta: '1' }, error: null })) };
    const fila = { emit: jest.fn().mockReturnValue({ subscribe: jest.fn() }) };
    const service = new (AlertasService as any)(repo, {}, fila);
    await service.create({ id_propriedade: 'p', motivo: 'Teste', nicho: NichoAlerta.MANEJO, data_alerta: '2026-01-01', prioridade });
    expect(repo.create.mock.calls[0][0].prioridade).toBe(prioridade ?? PrioridadeAlerta.MEDIA);
    expect(fila.emit).not.toHaveBeenCalled();
  });
});
