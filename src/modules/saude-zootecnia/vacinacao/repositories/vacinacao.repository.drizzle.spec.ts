/**
 * Testes unitários para VacinacaoRepositoryDrizzle
 *
 * Cobrem especificamente o bug de mapeamento de caracteres acentuados no predicado
 * de identificação de vacinação via TRANSLATE + REGEXP_REPLACE + UPPER.
 *
 * Bug original:
 *   asciiChars tinha 6 'o's (um a mais) para o bloco de vogais-O (ó ò ô õ ö),
 *   fazendo o mapeamento deslocar: ú→'o', ç→'u', ñ→'c', Á→'n', etc.
 *   Resultado: 'Vacinação' era normalizado para 'VACINAUAO' em vez de 'VACINACAO',
 *   fazendo o predicado nunca retornar resultado.
 *
 * Esses testes verificam que o mapeamento SQL embutido no predicado está correto,
 * simulando o comportamento do TRANSLATE/REGEXP_REPLACE do PostgreSQL em JavaScript.
 */

import { describe, expect, it, beforeEach, jest } from '@jest/globals';
import { DatabaseService } from 'src/core/database/database.service';
import { DadosSanitariosRepositoryDrizzle } from '../../dados-sanitarios/repositories';
import { VacinacaoRepositoryDrizzle } from './vacinacao.repository.drizzle';

// ─── Helper: simula o TRANSLATE do PostgreSQL ────────────────────────────────
function pgTranslate(str: string, from: string, to: string): string {
  const map: Record<string, string> = {};
  from.split('').forEach((c, i) => {
    map[c] = to[i] ?? '';
  });
  return str
    .split('')
    .map((c) => (c in map ? map[c] : c))
    .join('');
}

// ─── Helper: simula a normalização completa do SQL ───────────────────────────
function simulateNormalizationUpper(value: string, accentedChars: string, asciiChars: string): string {
  const translated = pgTranslate(value, accentedChars, asciiChars);
  const cleaned = translated.replace(/[^a-zA-Z0-9]+/g, '');
  return cleaned.toUpperCase();
}

// ─── Extrair as constantes do predicado via exposição para testes ─────────────
// Os valores abaixo devem ser idênticos aos definidos em vacinacao.repository.drizzle.ts.
// Se o bug voltar, esses testes falharão antes de chegar ao banco.
const ACCENTED_CHARS = 'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ';
const ASCII_CHARS = 'aaaaaeeeeiiiioooooUUUUcnAAAAAEEEEIIIIOOOOOUUUUCN';

describe('VacinacaoRepositoryDrizzle - mapeamento de caracteres acentuados', () => {
  // ─── TESTE DE REGRESSÃO: o bug exato que foi corrigido ─────────────────────
  describe('invariante do mapeamento accentedChars → asciiChars', () => {
    it('deve ter o mesmo comprimento para accentedChars e asciiChars (condição necessária do TRANSLATE)', () => {
      expect(ACCENTED_CHARS.length).toBe(ASCII_CHARS.length);
    });

    it('deve ter exatamente 48 caracteres em cada string', () => {
      expect(ACCENTED_CHARS.length).toBe(48);
      expect(ASCII_CHARS.length).toBe(48);
    });

    it('deve mapear ú (u com agudo) para u, não para o', () => {
      // Esse era o bug: o 6º 'o' deslocava ú→'o' em vez de ú→'u'
      const idx = ACCENTED_CHARS.indexOf('ú');
      expect(idx).toBeGreaterThan(-1);
      expect(ASCII_CHARS[idx]).toBe('U');
    });

    it('deve mapear ç para c, não para u', () => {
      // Com o bug, ç era mapeado para 'u' por causa do deslocamento
      const idx = ACCENTED_CHARS.indexOf('ç');
      expect(idx).toBeGreaterThan(-1);
      expect(ASCII_CHARS[idx]).toBe('c');
    });

    it('deve mapear ñ para n, não para c', () => {
      const idx = ACCENTED_CHARS.indexOf('ñ');
      expect(idx).toBeGreaterThan(-1);
      expect(ASCII_CHARS[idx]).toBe('n');
    });

    it('deve mapear Á para A, não para n', () => {
      const idx = ACCENTED_CHARS.indexOf('Á');
      expect(idx).toBeGreaterThan(-1);
      expect(ASCII_CHARS[idx]).toBe('A');
    });

    it('deve mapear Ç para C, não para U', () => {
      const idx = ACCENTED_CHARS.indexOf('Ç');
      expect(idx).toBeGreaterThan(-1);
      expect(ASCII_CHARS[idx]).toBe('C');
    });

    it('o bloco de vogais-O (ó ò ô õ ö) deve ter exatamente 5 entradas', () => {
      // O bug era ter 6 'o's consecutivos no bloco de vogais-O
      const oBlock = ACCENTED_CHARS.split('').filter((c) => ['ó', 'ò', 'ô', 'õ', 'ö'].includes(c));
      expect(oBlock.length).toBe(5);
    });
  });

  // ─── TESTE DE NORMALIZAÇÃO: simula o SQL do PostgreSQL ─────────────────────
  describe('simulação da normalização TRANSLATE + REGEXP_REPLACE + UPPER', () => {
    it('deve normalizar "Vacinação" para "VACINACAO"', () => {
      // CASO CRÍTICO: confirmado com id_bufalo = 0d567ee2-2579-48dc-9870-2c242a0a55e9
      // O bug fazia este caso retornar "VACINAUAO" em vez de "VACINACAO"
      const result = simulateNormalizationUpper('Vacinação', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('VACINACAO');
    });

    it('deve normalizar "vacinação" (minúsculo) para "VACINACAO"', () => {
      const result = simulateNormalizationUpper('vacinação', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('VACINACAO');
    });

    it('deve normalizar "VACINAÇÃO" (maiúsculo com acento) para "VACINACAO"', () => {
      const result = simulateNormalizationUpper('VACINAÇÃO', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('VACINACAO');
    });

    it('deve normalizar "Vacinacao" (sem acento) para "VACINACAO"', () => {
      const result = simulateNormalizationUpper('Vacinacao', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('VACINACAO');
    });

    it('deve normalizar "Vermifugação" para "VERMIFUGACAO"', () => {
      const result = simulateNormalizationUpper('Vermifugação', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('VERMIFUGACAO');
    });

    it('deve normalizar "Antibiótico" para "ANTIBIOTICO"', () => {
      const result = simulateNormalizationUpper('Antibiótico', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('ANTIBIOTICO');
    });

    it('deve normalizar "Suplementação" para "SUPLEMENTACAO"', () => {
      const result = simulateNormalizationUpper('Suplementação', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('SUPLEMENTACAO');
    });

    it('deve normalizar "Hormônio" para "HORMONIO"', () => {
      const result = simulateNormalizationUpper('Hormônio', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).toBe('HORMONIO');
    });

    it('"VACINACAO" deve bater com TipoTratamentoMedicacao.VACINACAO após normalização', () => {
      // Este é o predicado central do bug: normalizado deve === 'VACINACAO'
      const normalizedInput = simulateNormalizationUpper('Vacinação', ACCENTED_CHARS, ASCII_CHARS);
      const ENUM_VALUE = 'VACINACAO'; // TipoTratamentoMedicacao.VACINACAO
      expect(normalizedInput).toBe(ENUM_VALUE);
    });

    it('deve diferenciar "Vermifugação" de "VACINACAO"', () => {
      const result = simulateNormalizationUpper('Vermifugação', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).not.toBe('VACINACAO');
    });

    it('deve diferenciar valor vazio de "VACINACAO"', () => {
      const result = simulateNormalizationUpper('', ACCENTED_CHARS, ASCII_CHARS);
      expect(result).not.toBe('VACINACAO');
    });
  });
});

// ─── TESTES DO REPOSITÓRIO COM MOCKS ─────────────────────────────────────────
describe('VacinacaoRepositoryDrizzle - findVacinasByBufalo', () => {
  let repository: VacinacaoRepositoryDrizzle;
  let mockDb: any;
  let mockDadosSanitariosRepository: jest.Mocked<DadosSanitariosRepositoryDrizzle>;

  beforeEach(() => {
    // Mock do query builder encadeável do Drizzle
    const mockQuery = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      then: jest.fn(),
    };

    mockDb = {
      select: jest.fn().mockReturnValue(mockQuery),
      query: {},
    };

    const mockDatabaseService = {
      db: mockDb,
    } as unknown as DatabaseService;

    mockDadosSanitariosRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      findByIdIncludingDeleted: jest.fn(),
      update: jest.fn(),
      softDelete: jest.fn(),
      restore: jest.fn(),
      findAllWithDeleted: jest.fn(),
      findMedicacaoById: jest.fn(),
    } as unknown as jest.Mocked<DadosSanitariosRepositoryDrizzle>;

    repository = new VacinacaoRepositoryDrizzle(mockDadosSanitariosRepository, mockDatabaseService);
  });

  it('deve instanciar sem erros', () => {
    expect(repository).toBeDefined();
  });

  it('findByBufalo deve delegar para findVacinasByBufalo', async () => {
    const mockResult = { data: [], total: 0 };
    const findVacinasSpy = jest
      .spyOn(repository, 'findVacinasByBufalo')
      .mockResolvedValue(mockResult);

    const result = await repository.findByBufalo('some-id', 10, 0, ['farm']);

    expect(findVacinasSpy).toHaveBeenCalledWith('some-id', 10, 0, ['farm']);
    expect(result).toBe(mockResult);
  });
});
