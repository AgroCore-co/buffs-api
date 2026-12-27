import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { LoggerService } from '../../../core/logger/logger.service';
import { CreateMedicacaoDto } from './dto/create-medicacao.dto';
import { UpdateMedicacaoDto } from './dto/update-medicacao.dto';
import { formatDateFields, formatDateFieldsArray } from '../../../core/utils/date-formatter.utils';
import { ISoftDelete } from '../../../core/interfaces';
import { MedicamentosRepositoryDrizzle } from './repositories';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { CacheService, CacheTTL } from '../../../core/cache';

@Injectable()
export class MedicamentosService implements ISoftDelete {
  constructor(
    private readonly repository: MedicamentosRepositoryDrizzle,
    private readonly logger: LoggerService,
    private readonly authHelper: AuthHelperService,
    private readonly cacheService: CacheService,
  ) {}

  private getPropriedadeCacheKey(idPropriedade: string): string {
    return `medicacoes:propriedade:${idPropriedade}`;
  }

  private async invalidatePropriedadeCache(idPropriedade?: string | null): Promise<void> {
    if (!idPropriedade) return;
    await this.cacheService.del(this.getPropriedadeCacheKey(idPropriedade));
  }

  private async validarAcesso(user: any, propriedade: string | null): Promise<void> {
    if (!propriedade) throw new NotFoundException('Medicação não encontrada.');
    const userId = await this.authHelper.getUserId(user);
    await this.authHelper.validatePropriedadeAccess(userId, propriedade);
  }

  async create(dto: CreateMedicacaoDto, user: any) {
    await this.validarAcesso(user, dto.idPropriedade);
    const data = await this.repository.createFromDto(dto);
    await this.invalidatePropriedadeCache(dto.idPropriedade);
    return formatDateFields(data);
  }

  async findAll(user: any) {
    const userId = await this.authHelper.getUserId(user);
    const propriedades = await this.authHelper.getUserPropriedades(userId);
    const data = await this.repository.findAll(propriedades);
    return formatDateFieldsArray(data);
  }

  async findByPropriedade(id_propriedade: string, userId: string) {
    await this.authHelper.validatePropriedadeAccess(userId, id_propriedade);

    const cacheKey = this.getPropriedadeCacheKey(id_propriedade);
    return this.cacheService.getOrSet(
      cacheKey,
      async () => {
        const data = await this.repository.findByPropriedade(id_propriedade);
        return formatDateFieldsArray(data);
      },
      CacheTTL.LONG,
    );
  }

  async findOne(id_medicacao: string, user: any) {
    const data = await this.repository.findById(id_medicacao);

    if (!data) {
      throw new NotFoundException(`Medicação com ID ${id_medicacao} não encontrada.`);
    }

    await this.validarAcesso(user, data.idPropriedade);
    return formatDateFields(data);
  }

  async update(id_medicacao: string, dto: UpdateMedicacaoDto, user: any) {
    const existente = await this.repository.findById(id_medicacao);

    if (!existente) {
      throw new NotFoundException(`Medicação com ID ${id_medicacao} não encontrada.`);
    }

    await this.validarAcesso(user, existente.idPropriedade);
    if (dto.idPropriedade === null) throw new BadRequestException('A propriedade da medicação é obrigatória.');
    if (dto.idPropriedade && dto.idPropriedade !== existente.idPropriedade) {
      await this.validarAcesso(user, dto.idPropriedade);
      if (await this.repository.possuiRegistrosSanitarios(id_medicacao)) {
        throw new BadRequestException('Medicação vinculada a registros sanitários não pode mudar de propriedade.');
      }
    }
    const data = await this.repository.updateFromDto(id_medicacao, dto);

    await this.invalidatePropriedadeCache(existente.idPropriedade);
    if (dto.idPropriedade && dto.idPropriedade !== existente.idPropriedade) {
      await this.invalidatePropriedadeCache(dto.idPropriedade);
    }

    return formatDateFields(data);
  }

  async remove(id_medicacao: string, user: any) {
    return this.softDelete(id_medicacao, user);
  }

  async softDelete(id: string, user: any) {
    const existente = await this.repository.findById(id);

    if (!existente) {
      throw new NotFoundException(`Medicação com ID ${id} não encontrada.`);
    }

    await this.validarAcesso(user, existente.idPropriedade);
    const data = await this.repository.softDelete(id);

    await this.invalidatePropriedadeCache(existente.idPropriedade);

    return {
      message: 'Medicação removida com sucesso (soft delete)',
      data: formatDateFields(data),
    };
  }

  async restore(id: string, user: any) {
    const registro = await this.repository.findByIdIncludingDeleted(id);

    if (!registro) {
      throw new NotFoundException(`Medicação com ID ${id} não encontrada`);
    }

    await this.validarAcesso(user, registro.idPropriedade);
    if (!registro.deletedAt) {
      throw new BadRequestException('Esta medicação não está removida');
    }

    const data = await this.repository.restore(id);

    await this.invalidatePropriedadeCache(registro.idPropriedade);

    return {
      message: 'Medicação restaurada com sucesso',
      data: formatDateFields(data),
    };
  }

  async findAllWithDeleted(user: any): Promise<any[]> {
    const userId = await this.authHelper.getUserId(user);
    const propriedades = await this.authHelper.getUserPropriedades(userId);
    const data = await this.repository.findAllWithDeleted(propriedades);
    return formatDateFieldsArray(data);
  }
}
