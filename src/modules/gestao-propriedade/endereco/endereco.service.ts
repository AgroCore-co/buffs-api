import { ForbiddenException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { LoggerService } from '../../../core/logger/logger.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { CreateEnderecoDto } from './dto/create-endereco.dto';
import { UpdateEnderecoDto } from './dto/update-endereco.dto';
import { formatDateFields, formatDateFieldsArray } from '../../../core/utils/date-formatter.utils';
import { EnderecoRepositoryDrizzle } from './repositories';

import { Cargo, CARGOS_ADMINISTRACAO } from '../../usuario/enums/cargo.enum';

@Injectable()
export class EnderecoService {
  constructor(
    private readonly enderecoRepo: EnderecoRepositoryDrizzle,
    private readonly authHelper: AuthHelperService,
    private readonly logger: LoggerService,
  ) {}

  async create(createEnderecoDto: CreateEnderecoDto, authId: string) {
    const idCriador = await this.authHelper.getUserId({ sub: authId });
    try {
      const novoEndereco = await this.enderecoRepo.criar(createEnderecoDto, idCriador);
      return formatDateFields(novoEndereco);
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      this.logger.logError(error, { module: 'Endereco', method: 'create' });
      throw new InternalServerErrorException('Falha ao criar endereço.');
    }
  }

  private async getPropriedadesUsuario(user: any): Promise<string[]> {
    const userId = await this.authHelper.getUserId(user);

    try {
      return await this.authHelper.getUserPropriedades(userId);
    } catch (error) {
      if (error instanceof NotFoundException) {
        return [];
      }
      throw error;
    }
  }

  async findAllByUser(user: any) {
    try {
      const propriedadesUsuario = await this.getPropriedadesUsuario(user);

      if (propriedadesUsuario.length === 0) {
        return [];
      }

      const enderecos = await this.enderecoRepo.buscarPorPropriedades(propriedadesUsuario);
      return formatDateFieldsArray(enderecos);
    } catch (error) {
      this.logger.logError(error, { module: 'Endereco', method: 'findAllByUser' });
      throw new InternalServerErrorException('Falha ao listar endereços.');
    }
  }

  async findOne(id: string, user: any) {
    try {
      const propriedadesUsuario = await this.getPropriedadesUsuario(user);

      if (propriedadesUsuario.length === 0) {
        throw new NotFoundException('Endereço não encontrado.');
      }

      const endereco = await this.enderecoRepo.buscarPorIdComPropriedades(id, propriedadesUsuario);

      if (!endereco) {
        throw new NotFoundException('Endereço não encontrado.');
      }

      return formatDateFields(endereco);
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }

      this.logger.logError(error, { module: 'Endereco', method: 'findOne' });
      throw new InternalServerErrorException('Falha ao buscar endereço.');
    }
  }

  private async exigirEscopoDeEdicao(id: string, user: { sub?: string }, permitidos: readonly Cargo[]) {
    const usuario = await this.authHelper.getUserId(user);
    const [propriedades, administradas] = await Promise.all([
      this.enderecoRepo.listarPropriedadesAtivasDoEndereco(id),
      this.authHelper.listarPropriedadesPorCargo(usuario, permitidos),
    ]);
    if (!propriedades.length || propriedades.some(({ id }) => !administradas.includes(id)) || !await this.enderecoRepo.buscarPorId(id)) {
      throw new NotFoundException('Endereço não encontrado.');
    }
  }

  async update(id: string, updateEnderecoDto: UpdateEnderecoDto, user: any) {
    await this.exigirEscopoDeEdicao(id, user, CARGOS_ADMINISTRACAO);

    try {
      const enderecoAtualizado = await this.enderecoRepo.atualizar(id, updateEnderecoDto);
      if (!enderecoAtualizado) throw new NotFoundException('Endereço não encontrado.');
      return formatDateFields(enderecoAtualizado);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.logError(error, { module: 'Endereco', method: 'update', id });
      throw new InternalServerErrorException('Falha ao atualizar endereço.');
    }
  }

  async remove(id: string, user: any) {
    await this.exigirEscopoDeEdicao(id, user, [Cargo.PROPRIETARIO]);

    try {
      if (!await this.enderecoRepo.remover(id)) throw new NotFoundException('Endereço não encontrado.');
      return { message: 'Endereço deletado com sucesso.' };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.logger.logError(error, { module: 'Endereco', method: 'remove', id });
      throw new InternalServerErrorException('Falha ao remover endereço.');
    }
  }
}
