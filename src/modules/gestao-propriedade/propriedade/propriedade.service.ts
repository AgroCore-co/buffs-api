import { Injectable, NotFoundException, InternalServerErrorException, BadRequestException, HttpException, ConflictException, ForbiddenException } from '@nestjs/common';
import { LoggerService } from '../../../core/logger/logger.service';
import { AuthHelperService } from '../../../core/services/auth-helper.service';
import { CreatePropriedadeDto } from './dto/create-propriedade.dto';
import { UpdatePropriedadeDto } from './dto/update-propriedade.dto';
import { formatDateFields, formatDateFieldsArray } from '../../../core/utils/date-formatter.utils';
import { PropriedadeRepositoryDrizzle } from './repositories';

@Injectable()
export class PropriedadeService {
  constructor(
    private readonly propriedadeRepo: PropriedadeRepositoryDrizzle,
    private readonly authHelper: AuthHelperService,
    private readonly logger: LoggerService,
  ) {}

  async create(createPropriedadeDto: CreatePropriedadeDto, user: any) {
    const idDono = await this.authHelper.getUserId(user);

    try {
      const novaPropriedade = await this.propriedadeRepo.criar(createPropriedadeDto, idDono);
      return formatDateFields(novaPropriedade);
    } catch (error) {
      if (error instanceof HttpException && !(error instanceof InternalServerErrorException)) throw error;
      // Verifica erro de chave estrangeira (endereço não existe)
      if (error.message?.includes('foreign key')) {
        throw new BadRequestException(`O endereço com id ${createPropriedadeDto.idEndereco} não foi encontrado.`);
      }
      this.logger.logError(error, { module: 'Propriedade', method: 'create' });
      throw new InternalServerErrorException('Falha ao criar a propriedade.');
    }
  }

  /**
   * Lista todas as propriedades vinculadas ao usuário (como dono OU funcionário)
   */
  async findAll(user: any) {
    const userId = await this.authHelper.getUserId(user);
    let ids: string[];
    try {
      ids = await this.authHelper.getUserPropriedades(userId);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      ids = [];
    }
    const propriedades = formatDateFieldsArray(await this.propriedadeRepo.buscarPorIds(ids));
    return { message: 'Propriedades recuperadas com sucesso', total: propriedades.length, propriedades };
  }

  /**
   * Busca uma propriedade específica, garantindo que ela pertença ao usuário logado.
   */
  async findOne(id: string, user: any) {
    const userId = await this.authHelper.getUserId(user);
    await this.authHelper.validatePropriedadeAccess(userId, id);

    const propriedade = await this.propriedadeRepo.buscarPorIdInterno(id);

    if (!propriedade) {
      throw new NotFoundException(`Propriedade com ID ${id} não encontrada.`);
    }

    return formatDateFields(propriedade);
  }

  /**
   * Atualiza uma propriedade, verificando a posse antes de realizar a operação.
   * Apenas donos podem atualizar propriedades.
   */
  async update(id: string, updatePropriedadeDto: UpdatePropriedadeDto, user: any) {
    const userId = await this.authHelper.getUserId(user);

    // Verifica se o usuário é DONO da propriedade (apenas donos podem atualizar)
    await this.authHelper.validatePropriedadeAccess(userId, id);
    const propriedade = await this.propriedadeRepo.buscarPropriedadeComoDono(id, userId);

    if (!propriedade) {
      throw new NotFoundException(`Propriedade com ID ${id} não encontrada ou você não tem permissão para atualizá-la.`);
    }

    const propriedadeAtualizada = await this.propriedadeRepo.atualizar(id, updatePropriedadeDto);
    return formatDateFields(propriedadeAtualizada);
  }

  async transferirTitularidade(id: string, idNovoTitular: string): Promise<void> {
    try {
      await this.propriedadeRepo.transferirTitularidade(id, idNovoTitular);
    } catch (erro) {
      this.tratarErroTitularidade(erro, 'transferência');
    }
  }

  async restaurar(id: string): Promise<void> {
    try {
      await this.propriedadeRepo.restaurar(id);
    } catch (erro) {
      this.tratarErroTitularidade(erro, 'restauração');
    }
  }

  private tratarErroTitularidade(erro: unknown, operacao: 'transferência' | 'restauração' | 'remoção'): never {
    const falha = erro as { cause?: { code?: string }; code?: string } | null;
    switch (falha?.cause?.code ?? falha?.code) {
      case '42501':
        if (operacao === 'remoção') throw new NotFoundException('Propriedade não encontrada na organização.');
        throw new ForbiddenException(`A ${operacao} exige o titular atual com cargo de administrador na organização.`);
      case 'P0002': throw new NotFoundException('Propriedade não encontrada na organização.');
      case 'P0404': throw new NotFoundException('Novo titular sem vínculo na organização.');
      case '40001': throw new ConflictException('A titularidade ou um vínculo mudou durante a operação.');
      default: throw erro;
    }
  }

  /**
   * Remove uma propriedade, verificando a posse antes de deletar.
   * Apenas donos podem remover propriedades.
   */
  async remove(id: string): Promise<void> {
    try {
      await this.propriedadeRepo.remover(id);
    } catch (erro) {
      this.tratarErroTitularidade(erro, 'remoção');
    }
  }
}
