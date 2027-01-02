import { Injectable } from '@nestjs/common';
import { IaClient } from '../../../core/ia/ia-client';
import { CacheService } from '../../../core/cache/cache.service';
import { GenealogiaService } from '../../reproducao/genealogia/genealogia.service';
import { PredicaoProducaoResponseDto } from './dto';

@Injectable()
export class PredicaoProducaoService {
  constructor(
    private readonly ia: IaClient,
    private readonly cache: CacheService,
    private readonly genealogia: GenealogiaService,
  ) {}

  async predizerProducaoIndividual(idFemea: string, userId: string): Promise<PredicaoProducaoResponseDto> {
    const propriedade = await this.genealogia.propriedadeAutorizada(idFemea, { sub: userId });
    const cacheKey = `predicao:producao:${propriedade}:${userId}:${idFemea}`;
    const cached = await this.cache.get<PredicaoProducaoResponseDto>(cacheKey);
    if (cached) return cached;

    const dados = await this.ia.consultar<PredicaoProducaoResponseDto>({
      rota: '/predicao-individual', usuario: userId, propriedade, corpo: { idFemea },
      validar: dados => dados.idFemea === idFemea,
    });
    await this.cache.set(cacheKey, dados, 600000);
    return dados;
  }
}
