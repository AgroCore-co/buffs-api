import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { eq, and, inArray, isNull } from 'drizzle-orm';
import { usuariopropriedade, propriedade, usuario, endereco } from '../../../database/schema';

import { Cargo, CargoFuncionario, ehCargoFuncionario, podeAdministrarCargo } from '../enums/cargo.enum';

type Transacao = Parameters<Parameters<DatabaseService['db']['transaction']>[0]>[0];

@Injectable()
export class UsuarioPropriedadeRepositoryDrizzle {
  constructor(private readonly db: DatabaseService) {}

  private async comPropriedadeAdministrada<T>(
    solicitante: string,
    idPropriedade: string,
    executar: (tx: Transacao, cargo: Cargo, idEndereco: string | null) => Promise<T>,
  ): Promise<T> {
    return this.db.db.transaction(async tx => {
      const [fazenda] = await tx.select({ dono: propriedade.idDono, endereco: propriedade.idEndereco })
        .from(propriedade)
        .where(and(eq(propriedade.idPropriedade, idPropriedade), isNull(propriedade.deletedAt)))
        .for('update');
      if (!fazenda) throw new NotFoundException('Propriedade não encontrada.');
      const [vinculo] = fazenda.dono === solicitante ? [] : await tx.select({ cargo: usuariopropriedade.cargo })
        .from(usuariopropriedade)
        .where(and(eq(usuariopropriedade.idUsuario, solicitante), eq(usuariopropriedade.idPropriedade, idPropriedade)));
      const cargo = fazenda.dono === solicitante ? Cargo.PROPRIETARIO : vinculo?.cargo;
      if (cargo !== Cargo.PROPRIETARIO && cargo !== Cargo.GERENTE) {
        throw new ForbiddenException('Sem permissão para administrar esta propriedade.');
      }
      return executar(tx, cargo, fazenda.endereco);
    });
  }

  async criarFuncionario(
    solicitante: string,
    idPropriedade: string,
    dados: Omit<typeof usuario.$inferInsert, 'cargo'>,
    cargo: CargoFuncionario,
  ) {
    return this.comPropriedadeAdministrada(solicitante, idPropriedade, async (tx, cargoSolicitante, enderecoDaFazenda) => {
      if (!ehCargoFuncionario(cargo) || !podeAdministrarCargo(cargoSolicitante, cargo)) {
        throw new ForbiddenException('Sem permissão para atribuir este cargo na propriedade.');
      }
      if (dados.idEndereco) {
        const [valido] = dados.idEndereco === enderecoDaFazenda ? await tx.select({ id: endereco.idEndereco }).from(endereco)
          .where(and(eq(endereco.idEndereco, dados.idEndereco), isNull(endereco.deletedAt))) : [];
        if (!valido) throw new BadRequestException('Endereço indisponível para a propriedade do cadastro.');
      }
      const [perfil] = await tx.insert(usuario).values({ ...dados, cargo }).returning();
      await tx.insert(usuariopropriedade).values({ idUsuario: perfil.idUsuario, idPropriedade, cargo });
      return perfil;
    });
  }

  async atualizarCargoDoVinculo(solicitante: string, idUsuario: string, idPropriedade: string, cargo: Cargo) {
    if (!ehCargoFuncionario(cargo)) throw new BadRequestException('Cargo de funcionário inválido.');
    return this.alterarVinculo(solicitante, idUsuario, idPropriedade, cargo);
  }

  async desligarFuncionario(solicitante: string, idUsuario: string, idPropriedade: string) {
    await this.alterarVinculo(solicitante, idUsuario, idPropriedade, null);
  }

  private async alterarVinculo(solicitante: string, idUsuario: string, idPropriedade: string, novoCargo: CargoFuncionario | null) {
    if (solicitante === idUsuario) throw new ForbiddenException('Não é permitido administrar o próprio vínculo.');
    return this.comPropriedadeAdministrada(solicitante, idPropriedade, async (tx, cargoSolicitante) => {
      const chave = and(eq(usuariopropriedade.idUsuario, idUsuario), eq(usuariopropriedade.idPropriedade, idPropriedade));
      const [vinculo] = await tx.select({ cargo: usuariopropriedade.cargo }).from(usuariopropriedade).where(chave).for('update');
      if (!vinculo || !ehCargoFuncionario(vinculo.cargo)) throw new NotFoundException('Vínculo não encontrado.');
      if (!podeAdministrarCargo(cargoSolicitante, vinculo.cargo) ||
          (novoCargo !== null && !podeAdministrarCargo(cargoSolicitante, novoCargo))) {
        throw new ForbiddenException('Sem permissão para alterar este vínculo.');
      }
      if (novoCargo === null) {
        await tx.delete(usuariopropriedade).where(chave);
      } else {
        await tx.update(usuariopropriedade).set({ cargo: novoCargo }).where(chave);
      }
    });
  }

  async listarCargosAtivos(idUsuario: string) {
    return this.db.db.select({ idPropriedade: usuariopropriedade.idPropriedade, cargo: usuariopropriedade.cargo })
      .from(usuariopropriedade)
      .innerJoin(propriedade, eq(propriedade.idPropriedade, usuariopropriedade.idPropriedade))
      .where(and(eq(usuariopropriedade.idUsuario, idUsuario), isNull(propriedade.deletedAt)));
  }

  /**
   * Lista todas as propriedades de um usuário
   */
  async listarPropriedadesPorUsuario(idUsuario: string) {
    const resultado = await this.db.db
      .select({
        id_propriedade: usuariopropriedade.idPropriedade,
      })
      .from(usuariopropriedade)
      .where(eq(usuariopropriedade.idUsuario, idUsuario));

    return resultado.map((r) => r.id_propriedade);
  }

  /** Lista os vínculos que ainda concedem acesso operacional. */
  async listarPropriedadesAtivasPorUsuario(idUsuario: string): Promise<string[]> {
    const resultado = await this.db.db
      .select({ idPropriedade: propriedade.idPropriedade })
      .from(usuariopropriedade)
      .innerJoin(propriedade, eq(propriedade.idPropriedade, usuariopropriedade.idPropriedade))
      .where(and(eq(usuariopropriedade.idUsuario, idUsuario), isNull(propriedade.deletedAt)));

    return resultado.map(({ idPropriedade }) => idPropriedade);
  }

  /**
   * Lista todos os funcionários de uma propriedade
   */
  async listarUsuariosPorPropriedade(idPropriedade: string) {
    const resultado = await this.db.db
      .select()
      .from(usuariopropriedade)
      .innerJoin(usuario, eq(usuariopropriedade.idUsuario, usuario.idUsuario))
      .where(eq(usuariopropriedade.idPropriedade, idPropriedade));

    return resultado.map(({ usuario: usuarioData, usuariopropriedade: vinculo }) => ({ ...usuarioData, cargo: vinculo.cargo }));
  }

  /**
   * Lista funcionários de múltiplas propriedades
   */
  async listarUsuariosPorPropriedades(idsPropriedades: string[]) {
    if (idsPropriedades.length === 0) {
      return [];
    }

    const resultado = await this.db.db
      .select()
      .from(usuariopropriedade)
      .innerJoin(usuario, eq(usuariopropriedade.idUsuario, usuario.idUsuario))
      .innerJoin(propriedade, eq(usuariopropriedade.idPropriedade, propriedade.idPropriedade))
      .where(inArray(usuariopropriedade.idPropriedade, idsPropriedades));

    return resultado.map(({ usuario: usuarioData, propriedade: propriedadeData, usuariopropriedade: vinculo }) => ({
      ...usuarioData,
      cargo: vinculo.cargo,
      propriedade: {
        id_propriedade: propriedadeData.idPropriedade,
        nome: propriedadeData.nome,
      },
    }));
  }

  /**
   * Verifica se usuário está vinculado a uma propriedade
   */
  async estaVinculado(idUsuario: string, idPropriedade: string) {
    const resultado = await this.db.db
      .select()
      .from(usuariopropriedade)
      .where(and(eq(usuariopropriedade.idUsuario, idUsuario), eq(usuariopropriedade.idPropriedade, idPropriedade)))
      .limit(1);

    return resultado.length > 0;
  }
}
