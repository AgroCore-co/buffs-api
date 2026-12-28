import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { CreateVacinacaoDto } from './dto/create-vacinacao.dto';
import { UpdateVacinacaoDto } from './dto/update-vacinacao.dto';
import { formatDateFields, formatDateFieldsArray } from '../../../core/utils/date-formatter.utils';
import { VacinacaoRepositoryDrizzle } from './repositories';
import { PaginationDto, PaginatedResponse } from '../../../core/dto/pagination.dto';
import { calculatePaginationParams, createPaginatedResponse } from '../../../core/utils/pagination.utils';
import { AuthHelperService } from '../../../core/services/auth-helper.service';

@Injectable()
export class VacinacaoService {
  constructor(
    private readonly repository: VacinacaoRepositoryDrizzle,
    private readonly auth: AuthHelperService,
  ) {}

  async create(dto: CreateVacinacaoDto, idBufalo: string, authId: string) {
    const usuario = await this.auth.getUserId({ sub: authId });
    const propriedades = await this.auth.getUserPropriedades(usuario);
    const animal = await this.repository.findAnimal(idBufalo, propriedades);
    if (!animal) throw new NotFoundException('Animal não encontrado.');
    await this.validarVacina(dto.idMedicacao, animal.idPropriedade);

    return formatDateFields(await this.repository.create(dto, idBufalo, usuario));
  }

  async findAllByBufalo(idBufalo: string, pagination: PaginationDto, authId: string): Promise<PaginatedResponse<any>> {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    if (!await this.repository.findAnimal(idBufalo, propriedades)) throw new NotFoundException('Animal não encontrado.');
    const { page = 1, limit = 10 } = pagination;
    const { offset } = calculatePaginationParams(page, limit);
    const { data, total } = await this.repository.findByBufalo(idBufalo, limit, offset, propriedades);
    return createPaginatedResponse(formatDateFieldsArray(data), total, page, limit);
  }

  async findVacinasByBufaloId(idBufalo: string, pagination: PaginationDto, authId: string) {
    return this.findAllByBufalo(idBufalo, pagination, authId);
  }

  async findOne(id: string, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    return formatDateFields(this.exigirRegistro(await this.repository.findById(id, propriedades)));
  }

  async update(id: string, dto: UpdateVacinacaoDto, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    const atual = this.exigirRegistro(await this.repository.findById(id, propriedades));

    if (dto.idMedicacao !== undefined) {
      const animal = atual.idBufalo && await this.repository.findAnimal(atual.idBufalo, propriedades);
      if (!animal) throw new NotFoundException('Animal não encontrado.');
      await this.validarVacina(dto.idMedicacao, animal.idPropriedade);
    } else if (!atual.idMedicao && dto.doenca !== undefined &&
      !/^(vacin|imuniz)/.test(dto.doenca?.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() ?? '')) {
      throw new BadRequestException('A descrição deve identificar a vacinação sem medicação vinculada.');
    }
    return formatDateFields(this.exigirRegistro(await this.repository.update(id, dto, propriedades)));
  }

  async remove(id: string, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    const data = this.exigirRegistro(await this.repository.softDelete(id, propriedades));
    return { message: 'Registo de vacinação removido com sucesso (soft delete)', data: formatDateFields(data) };
  }

  async restore(id: string, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    const registro = this.exigirRegistro(await this.repository.findByIdIncludingDeleted(id, propriedades));
    if (!registro.deletedAt) throw new BadRequestException('Este registro não está removido');
    const data = this.exigirRegistro(await this.repository.restore(id, propriedades));
    return { message: 'Registo de vacinação restaurado com sucesso', data: formatDateFields(data) };
  }

  async findAllWithDeleted(authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    return formatDateFieldsArray(await this.repository.findAllWithDeleted(propriedades));
  }

  private exigirRegistro<T>(registro: T | null | undefined): T {
    if (!registro) throw new NotFoundException('Registo de vacinação não encontrado.');
    return registro;
  }

  private async validarVacina(idMedicacao: string, idPropriedade: string | null) {
    const medicacao = idMedicacao && await this.repository.findMedicacaoById(idMedicacao);
    if (!medicacao || medicacao.deletedAt || medicacao.idPropriedade !== idPropriedade ||
      !this.repository.isVacina(medicacao)) {
      throw new BadRequestException('Vacina indisponível para a propriedade do animal.');
    }
  }
}
