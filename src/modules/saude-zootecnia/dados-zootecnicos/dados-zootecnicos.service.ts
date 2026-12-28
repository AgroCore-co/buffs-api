import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { CreateDadoZootecnicoDto } from './dto/create-dado-zootecnico.dto';
import { UpdateDadoZootecnicoDto } from './dto/update-dado-zootecnico.dto';
import { PaginationDto } from '../../../core/dto/pagination.dto';
import { PaginatedResponse } from '../../../core/dto/pagination.dto';
import { createPaginatedResponse, calculatePaginationParams } from '../../../core/utils/pagination.utils';
import { formatDateFields, formatDateFieldsArray } from '../../../core/utils/date-formatter.utils';
import { DadosZootecnicosRepositoryDrizzle } from './repositories';
import { AuthHelperService } from '../../../core/services/auth-helper.service';

@Injectable()
export class DadosZootecnicosService {
  constructor(
    private readonly repository: DadosZootecnicosRepositoryDrizzle,
    private readonly auth: AuthHelperService,
  ) {}

  async create(dto: CreateDadoZootecnicoDto, idBufalo: string, authId: string) {
    const usuario = await this.auth.getUserId({ sub: authId });
    const propriedades = await this.auth.getUserPropriedades(usuario);
    if (!await this.repository.findAnimal(idBufalo, propriedades)) throw new NotFoundException('Animal não encontrado.');

    return formatDateFields(await this.repository.createFromDto(dto, idBufalo, usuario));
  }

  async findAllByBufalo(idBufalo: string, pagination: PaginationDto, authId: string): Promise<PaginatedResponse<any>> {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    if (!await this.repository.findAnimal(idBufalo, propriedades)) throw new NotFoundException('Animal não encontrado.');
    const { page = 1, limit = 10 } = pagination;
    const { offset } = calculatePaginationParams(page, limit);
    const { data, total } = await this.repository.findAllByBufalo(idBufalo, limit, offset, propriedades);
    return createPaginatedResponse(formatDateFieldsArray(data), total, page, limit);
  }

  async findAllByPropriedade(idPropriedade: string, pagination: PaginationDto, authId: string) {
    await this.auth.validatePropriedadeAccess(await this.auth.getUserId({ sub: authId }), idPropriedade);
    const { page = 1, limit = 10 } = pagination;
    const { offset } = calculatePaginationParams(page, limit);
    const { data, total } = await this.repository.findAllByPropriedade(idPropriedade, limit, offset);
    return createPaginatedResponse(formatDateFieldsArray(data), total, page, limit);
  }

  async findOne(id: string, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    return formatDateFields(this.exigirRegistro(await this.repository.findById(id, propriedades)));
  }

  async update(id: string, dto: UpdateDadoZootecnicoDto, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    return formatDateFields(this.exigirRegistro(await this.repository.updateFromDto(id, dto, propriedades)));
  }

  async remove(id: string, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    const data = this.exigirRegistro(await this.repository.softDelete(id, propriedades));
    return { message: 'Registro removido com sucesso (soft delete)', data: formatDateFields(data) };
  }

  async restore(id: string, authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    const registro = this.exigirRegistro(await this.repository.findByIdIncludingDeleted(id, propriedades));
    if (!registro.deletedAt) throw new BadRequestException('Este registro não está removido');
    const data = this.exigirRegistro(await this.repository.restore(id, propriedades));
    return { message: 'Registro restaurado com sucesso', data: formatDateFields(data) };
  }

  async findAllWithDeleted(authId: string) {
    const propriedades = await this.auth.getPropriedadesDoUsuario({ sub: authId });
    return formatDateFieldsArray(await this.repository.findAllWithDeleted(propriedades));
  }

  private exigirRegistro<T>(registro: T | null | undefined): T {
    if (!registro) throw new NotFoundException('Registro não encontrado.');
    return registro;
  }
}
