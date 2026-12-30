import * as ExcelJS from 'exceljs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufalosPlanilhaService } from './bufalos-planilha.service';

describe('planilha de búfalos', () => {
  it('importa linhas válidas e informa brincos ausentes ou duplicados', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Búfalos');
    sheet.addRow(['nome', 'brinco', 'sexo']);
    sheet.addRow(['Primeiro', 'A1', 'F']);
    sheet.addRow(['Repetido', 'A1', 'M']);
    sheet.addRow(['Sem brinco', '', 'F']);
    sheet.addRow(['Existente', 'B2', 'F']);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const db = { db: { query: { bufalo: { findMany: jest.fn().mockResolvedValue([{ brinco: 'B2' }]) } } } };
    const animais = { create: jest.fn(), criarLotePlanilha: jest.fn().mockResolvedValue(['A1']) };
    const validator = { validateFile: jest.fn(), validatePropriedadeAccess: jest.fn(), checkRateLimit: jest.fn() };
    const auth = { getUserId: jest.fn().mockResolvedValue('u') };
    const service = new BufalosPlanilhaService(db as any, animais as any, validator as any, auth as any);
    const result = await service.importar('f47ac10b-58cc-4372-a567-0e02b2c3d479', {}, { buffer } as any);
    expect(result.imported).toBe(1);
    expect(result.errors.map((e) => e.row)).toEqual([3, 4, 5]);
    expect(result.errors[0]).toMatchObject({ field: 'brinco', value: 'A1', message: expect.stringContaining('2 ocorrências') });
    expect(result.errors[2]).toMatchObject({ field: 'brinco', value: 'B2', message: expect.stringContaining('2 ocorrências') });
    expect(animais.criarLotePlanilha).toHaveBeenCalledTimes(1);
    expect(animais.create).not.toHaveBeenCalled();
  });
  it('exporta os dados no formato aceito pela importação', async () => {
    const id = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
    const findMany = jest
      .fn()
      .mockResolvedValueOnce([{ nome: 'Luna', brinco: 'B10', sexo: 'F', brincoOriginal: 'B01' }])
      .mockResolvedValueOnce([]);
    const consulta = { query: { bufalo: { findMany } } };
    const db = { db: { ...consulta, transaction: async (executar: (tx: typeof consulta) => Promise<void>) => executar(consulta) } };
    const animais = { create: jest.fn(), criarLotePlanilha: jest.fn().mockResolvedValue(['B10']) };
    const validator = { validateFile: jest.fn(), validatePropriedadeAccess: jest.fn(), checkRateLimit: jest.fn() };
    const auth = { getUserId: jest.fn().mockResolvedValue('u') };
    const service = new BufalosPlanilhaService(db as any, animais as any, validator as any, auth as any);
    const diretorio = await mkdtemp(join(tmpdir(), 'teste-planilha-'));
    try {
      const arquivo = join(diretorio, 'bufalos.xlsx');
      await service.exportar(id, {}, arquivo);
      const result = await service.importar(id, {}, { buffer: await readFile(arquivo) } as any);
      expect(result.imported).toBe(1);
      expect(animais.criarLotePlanilha).toHaveBeenCalledWith(id, [
        expect.objectContaining({ nome: 'Luna', brinco: 'B10', brinco_original: 'B01', sexo: 'F' }),
      ], {});
    } finally {
      await rm(diretorio, { recursive: true, force: true });
    }
  });

  it('nega acesso antes de ler ou gravar registros', async () => {
    const validator = { validatePropriedadeAccess: jest.fn().mockRejectedValue(new Error('Acesso negado')) };
    const db = { db: { transaction: jest.fn() } };
    const service = new BufalosPlanilhaService(db as any, {} as any, validator as any, { getUserId: jest.fn().mockResolvedValue('u') } as any);
    await expect(service.exportar('outra', {}, '')).rejects.toThrow('Acesso negado');
    expect(db.db.transaction).not.toHaveBeenCalled();
  });

  it('rejeita referência a grupo de outra propriedade', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Búfalos');
    sheet.addRow(['nome', 'brinco', 'sexo', 'idGrupo']);
    sheet.addRow(['Luna', 'B10', 'F', 'f47ac10b-58cc-4372-a567-0e02b2c3d480']);
    const db = {
      db: { query: { bufalo: { findMany: jest.fn().mockResolvedValue([]) }, grupo: { findFirst: jest.fn().mockResolvedValue(undefined) } } },
    };
    const animais = { create: jest.fn(), criarLotePlanilha: jest.fn().mockRejectedValue(new Error('Grupo indisponível')) };
    const validator = { validateFile: jest.fn(), validatePropriedadeAccess: jest.fn(), checkRateLimit: jest.fn() };
    const service = new BufalosPlanilhaService(db as any, animais as any, validator as any, { getUserId: jest.fn().mockResolvedValue('u') } as any);
    const result = await service.importar('f47ac10b-58cc-4372-a567-0e02b2c3d479', {}, {
      buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
    } as any);
    expect(result.imported).toBe(0);
    expect(result.errors[0].message).toContain('idGrupo');
    expect(animais.create).not.toHaveBeenCalled();
  });

  it('permite a linha seguinte quando a primeira tentativa com o mesmo brinco falha', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Búfalos');
    sheet.addRow(['nome', 'brinco', 'sexo']);
    sheet.addRow(['Inválida', 'A1', 'X']);
    sheet.addRow(['Válida', 'A1', 'F']);
    const db = { db: { query: { bufalo: { findMany: jest.fn().mockResolvedValue([]) } } } };
    const animais = { create: jest.fn(), criarLotePlanilha: jest.fn().mockResolvedValue(['A1']) };
    const validator = { validateFile: jest.fn(), validatePropriedadeAccess: jest.fn(), checkRateLimit: jest.fn() };
    const service = new BufalosPlanilhaService(db as any, animais as any, validator as any, { getUserId: async () => 'usuario' } as any);
    const result = await service.importar('f47ac10b-58cc-4372-a567-0e02b2c3d479', {}, { buffer: Buffer.from(await workbook.xlsx.writeBuffer()) } as any);
    expect(result.imported).toBe(1);
    expect(result.errors.map(erro => erro.row)).toEqual([2]);
    expect(animais.criarLotePlanilha).toHaveBeenCalledWith('f47ac10b-58cc-4372-a567-0e02b2c3d479', [
      expect.objectContaining({ nome: 'Válida', brinco: 'A1' }),
    ], {});
  });
});
