import { AlertasService } from './alerta.service';
import { NichoAlerta } from './dto/create-alerta.dto';

describe('AlertasService - deduplicação de alertas', () => {
  it('não cria duplicata quando um alerta mais antigo ainda não foi visto', async () => {
    const repo = { findExisting: jest.fn().mockResolvedValue({ data: [{ idAlerta: 'novo', visto: true }, { idAlerta: 'pendente', visto: false }], error: null }) };
    const service = new AlertasService(repo as any, {} as any, {} as any);
    const criar = jest.spyOn(service, 'create').mockResolvedValue({} as any);
    const resultado = await service.createIfNotExists({ id_propriedade: 'p', motivo: 'motivo', nicho: NichoAlerta.MANEJO, data_alerta: '2025-01-01', tipo_evento_origem: 'PARTO', id_evento_origem: 'evento' });
    expect(resultado).toMatchObject({ idAlerta: 'pendente' });
    expect(criar).not.toHaveBeenCalled();
  });
});
