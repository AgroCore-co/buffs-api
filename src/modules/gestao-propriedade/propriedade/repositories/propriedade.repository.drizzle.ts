import { ForbiddenException, HttpException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { LoggerService } from 'src/core/logger/logger.service';
import { eq, and, inArray, isNull, sql } from 'drizzle-orm';
import { endereco, organizacao, propriedade, usuarioorganizacao, usuariopropriedade } from 'src/database/schema';
import { CreatePropriedadeDto } from '../dto/create-propriedade.dto';
import { UpdatePropriedadeDto } from '../dto/update-propriedade.dto';

import { contextoOrganizacao } from '../../../../core/organizacao/contexto-organizacao';

/**
 * Repository Drizzle para operações de Propriedade.
 * Isola queries do Drizzle da lógica de negócio.
 */
@Injectable()
export class PropriedadeRepositoryDrizzle {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly logger: LoggerService,
  ) {}

  /**
   * Cria uma nova propriedade
   */
  async criar(createPropriedadeDto: CreatePropriedadeDto, idDono: string) {
    try {
      const escopo = contextoOrganizacao.getStore();
      return await this.databaseService.db.transaction(async tx => {
        let idOrganizacao = escopo?.idOrganizacao;
        if (!idOrganizacao) {
          // Serializa o primeiro cadastro sem pedir UPDATE sobre a tabela de usuários.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${'onboarding:' + idDono}, 0))`);
          const vinculos = await tx.select({ id: usuarioorganizacao.idOrganizacao }).from(usuarioorganizacao)
            .where(eq(usuarioorganizacao.idUsuario, idDono)).limit(2);
          if (vinculos.length > 0) {
            throw new ForbiddenException('Selecione a organização antes de cadastrar uma propriedade.');
          }
          const [nova] = await tx.insert(organizacao).values({ nome: createPropriedadeDto.nome }).returning();
          idOrganizacao = nova.idOrganizacao;
          await tx.insert(usuarioorganizacao).values({ idUsuario: idDono, idOrganizacao, cargo: 'ADMIN' });
        }
        const [vinculo] = await tx.select({ cargo: usuarioorganizacao.cargo }).from(usuarioorganizacao)
          .where(and(eq(usuarioorganizacao.idOrganizacao, idOrganizacao), eq(usuarioorganizacao.idUsuario, idDono))).for('share');
        if (vinculo?.cargo !== 'ADMIN') throw new ForbiddenException('Apenas administradores podem cadastrar propriedades na organização.');

        const [local] = await tx.select({ criador: endereco.idCriador }).from(endereco)
          .where(and(eq(endereco.idEndereco, createPropriedadeDto.idEndereco), isNull(endereco.deletedAt))).for('update');
        const usos = await tx.selectDistinct({ id: propriedade.idOrganizacao }).from(propriedade)
          .where(eq(propriedade.idEndereco, createPropriedadeDto.idEndereco));
        if (!local || usos.some(uso => uso.id !== idOrganizacao) || (usos.length === 0 && local.criador !== idDono)) {
          throw new ForbiddenException('Endereço indisponível para esta organização.');
        }

        const [novaPropriedade] = await tx.insert(propriedade).values({
          nome: createPropriedadeDto.nome,
          cnpj: createPropriedadeDto.cnpj,
          idEndereco: createPropriedadeDto.idEndereco,
          pAbcb: createPropriedadeDto.p_abcb,
          tipoManejo: createPropriedadeDto.tipoManejo,
          idDono,
          idOrganizacao,
        }).returning();
        return novaPropriedade;
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'criar',
        dto: createPropriedadeDto,
        idDono,
      });
      throw new InternalServerErrorException(`Erro ao criar propriedade: ${error.message}`);
    }
  }

  async buscarPorIds(ids: string[]) {
    if (!ids.length) return [];
    return this.databaseService.db.select().from(propriedade)
      .where(and(inArray(propriedade.idPropriedade, ids), isNull(propriedade.deletedAt)));
  }

  /**
   * Busca propriedades onde o usuário é dono
   */
  async buscarPropriedadesComoDono(userId: string) {
    try {
      return await this.databaseService.db.query.propriedade.findMany({
        where: and(eq(propriedade.idDono, userId), isNull(propriedade.deletedAt)),
      });
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'buscarPropriedadesComoDono',
        userId,
      });
      throw new InternalServerErrorException(`Erro ao buscar propriedades como dono: ${error.message}`);
    }
  }

  /**
   * Busca propriedades onde o usuário é funcionário
   */
  async buscarPropriedadesComoFuncionario(userId: string) {
    try {
      return await this.databaseService.db.select({ propriedade }).from(usuariopropriedade)
        .innerJoin(propriedade, eq(propriedade.idPropriedade, usuariopropriedade.idPropriedade))
        .where(and(eq(usuariopropriedade.idUsuario, userId), isNull(propriedade.deletedAt)));
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'buscarPropriedadesComoFuncionario',
        userId,
      });
      throw new InternalServerErrorException(`Erro ao buscar propriedades como funcionário: ${error.message}`);
    }
  }

  /**
   * Busca uma propriedade por ID (uso interno após validação de acesso)
   */
  async buscarPorIdInterno(idPropriedade: string) {
    try {
      return await this.databaseService.db.query.propriedade.findFirst({
        where: and(eq(propriedade.idPropriedade, idPropriedade), isNull(propriedade.deletedAt)),
      });
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'buscarPorIdInterno',
        idPropriedade,
      });
      throw new InternalServerErrorException(`Erro ao buscar propriedade: ${error.message}`);
    }
  }

  /**
   * Busca uma propriedade por ID onde o usuário é dono
   */
  async buscarPropriedadeComoDono(idPropriedade: string, userId: string) {
    try {
      return await this.databaseService.db.query.propriedade.findFirst({
        where: and(eq(propriedade.idPropriedade, idPropriedade), eq(propriedade.idDono, userId), isNull(propriedade.deletedAt)),
      });
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'buscarPropriedadeComoDono',
        idPropriedade,
        userId,
      });
      throw new InternalServerErrorException(`Erro ao buscar propriedade como dono: ${error.message}`);
    }
  }

  /**
   * Busca vínculo de funcionário com propriedade
   */
  async buscarVinculoFuncionario(idPropriedade: string, userId: string) {
    try {
      return await this.databaseService.db.query.usuariopropriedade.findFirst({
        where: and(eq(usuariopropriedade.idPropriedade, idPropriedade), eq(usuariopropriedade.idUsuario, userId)),
        with: {
          propriedade: true,
        },
      });
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'buscarVinculoFuncionario',
        idPropriedade,
        userId,
      });
      throw new InternalServerErrorException(`Erro ao buscar vínculo de funcionário: ${error.message}`);
    }
  }

  /**
   * Atualiza uma propriedade
   */
  async atualizar(id: string, updatePropriedadeDto: UpdatePropriedadeDto) {
    try {
      // Mapear snake_case (DTO) para camelCase (schema)
      const updateData: any = {
        updatedAt: new Date().toISOString(),
      };

      if (updatePropriedadeDto.nome !== undefined) updateData.nome = updatePropriedadeDto.nome;
      if (updatePropriedadeDto.p_abcb !== undefined) updateData.pAbcb = updatePropriedadeDto.p_abcb;
      if (updatePropriedadeDto.tipoManejo !== undefined) updateData.tipoManejo = updatePropriedadeDto.tipoManejo;

      const [propriedadeAtualizada] = await this.databaseService.db
        .update(propriedade)
        .set(updateData)
        .where(eq(propriedade.idPropriedade, id))
        .returning();

      return propriedadeAtualizada;
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'atualizar',
        id,
        dto: updatePropriedadeDto,
      });
      throw new InternalServerErrorException(`Erro ao atualizar propriedade: ${error.message}`);
    }
  }

  /**
   * Remove uma propriedade
   */
  async remover(id: string) {
    try {
      const agora = new Date().toISOString();
      await this.databaseService.db.update(propriedade)
        .set({ deletedAt: agora, updatedAt: agora })
        .where(and(eq(propriedade.idPropriedade, id), isNull(propriedade.deletedAt)));
    } catch (error) {
      this.logger.logError(error, {
        repository: 'PropriedadeRepositoryDrizzle',
        method: 'remover',
        id,
      });
      throw new InternalServerErrorException(`Erro ao remover propriedade: ${error.message}`);
    }
  }
}
