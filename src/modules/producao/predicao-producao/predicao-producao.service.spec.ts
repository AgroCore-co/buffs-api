import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { IaClient } from '../../../core/ia/ia-client';
import { CacheService } from '../../../core/cache/cache.service';
import { PredicaoProducaoService } from './predicao-producao.service';
import { GenealogiaService } from '../../reproducao/genealogia/genealogia.service';
import { NotFoundException } from '@nestjs/common';

describe('PredicaoProducaoService', () => {
  let service: PredicaoProducaoService;
  let cliente: jest.Mocked<IaClient>;

  let cacheService: jest.Mocked<CacheService>;
  let genealogiaService: jest.Mocked<GenealogiaService>;

  const buildResposta = (idFemea: string, litros = 1200) => ({
    idFemea,
    predicaoLitros: litros,
    classificacaoPotencial: 'ALTA',
    percentualVsMedia: 12.5,
    producaoMediaPropriedade: 1066,
    idPropriedade: 1,
    featuresUtilizadas: ['idade', 'producao_anterior'],
    dataPredicao: '2026-04-13T12:00:00.000Z',
  });

  beforeEach(() => {
    cliente = { consultar: jest.fn() } as unknown as jest.Mocked<IaClient>;

    cacheService = {
      get: jest.fn(),
      set: jest.fn(),
    } as unknown as jest.Mocked<CacheService>;

    genealogiaService = { propriedadeAutorizada: jest.fn<any>().mockResolvedValue('fazenda') } as unknown as jest.Mocked<GenealogiaService>;
    service = new PredicaoProducaoService(cliente, cacheService, genealogiaService);
  });

  it('nega acesso antes de consultar o cache ou a IA', async () => {
    genealogiaService.propriedadeAutorizada.mockRejectedValue(new NotFoundException());
    await expect(service.predizerProducaoIndividual('animal', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(cacheService.get).not.toHaveBeenCalled();
    expect(cliente.consultar).not.toHaveBeenCalled();
  });

  it('deve retornar predição do cache quando houver HIT', async () => {
    const cached = buildResposta('123e4567-e89b-42d3-a456-426614174000', 1300);
    cacheService.get.mockResolvedValue(cached);

    const result = await service.predizerProducaoIndividual('123e4567-e89b-42d3-a456-426614174000', 'user-1');

    expect(result).toEqual(cached);
    expect(cliente.consultar).not.toHaveBeenCalled();
    expect(cacheService.set).not.toHaveBeenCalled();
  });

  it('deve consultar IA e persistir cache quando houver MISS', async () => {
    const idFemea = '123e4567-e89b-42d3-a456-426614174001';
    const payload = buildResposta(idFemea, 1111);

    cacheService.get.mockResolvedValue(undefined);
    cliente.consultar.mockResolvedValue(payload);

    const result = await service.predizerProducaoIndividual(idFemea, 'user-10');

    expect(result).toEqual(payload);
    expect(cliente.consultar).toHaveBeenCalledWith(expect.objectContaining({
      rota: '/predicao-individual', corpo: { idFemea }, propriedade: 'fazenda', usuario: 'user-10',
    }));
    expect(cacheService.set).toHaveBeenCalledWith(`predicao:producao:fazenda:user-10:${idFemea}`, payload, 600000);
  });

  it('deve isolar cache por usuario e femea', async () => {
    cacheService.get.mockResolvedValue(undefined);
    cliente.consultar.mockImplementation(async ({ corpo }) => {
      const idFemea = corpo?.idFemea as string;
      const litros = idFemea.endsWith('1') ? 900 : 1500;
      return buildResposta(idFemea, litros) as any;
    });

    const idFemeaA = '123e4567-e89b-42d3-a456-426614174001';
    const idFemeaB = '123e4567-e89b-42d3-a456-426614174002';

    await service.predizerProducaoIndividual(idFemeaA, 'user-77');
    await service.predizerProducaoIndividual(idFemeaB, 'user-77');

    expect(cacheService.get).toHaveBeenNthCalledWith(1, `predicao:producao:fazenda:user-77:${idFemeaA}`);
    expect(cacheService.get).toHaveBeenNthCalledWith(2, `predicao:producao:fazenda:user-77:${idFemeaB}`);
    expect(cliente.consultar).toHaveBeenCalledTimes(2);
  });
});
