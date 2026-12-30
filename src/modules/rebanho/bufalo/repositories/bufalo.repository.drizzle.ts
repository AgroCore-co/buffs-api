import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { DatabaseService } from 'src/core/database/database.service';
import { eq, and, or, inArray, ilike, sql, desc, asc, count, isNull, gt, exists } from 'drizzle-orm';
import { bufalo, raca, grupo, propriedade, materialgenetico } from 'src/database/schema';

import { BrincoEmUsoException } from '../brinco-em-uso.exception';

/**
 * Repository para queries de búfalos usando Drizzle ORM.
 * POC: Implementação paralela ao repositório Supabase original.
 *
 * **Responsabilidades:**
 * - Executar queries no PostgreSQL via Drizzle
 * - Retornar dados brutos (sem processamento)
 * - Não contém lógica de negócio
 *
 * **Diferenças principais do Supabase:**
 * - Usa conexão TCP direta ao PostgreSQL (não HTTP/PostgREST)
 * - Type-safe baseado no schema introspectado
 * - Paginação via .limit().offset() ao invés de .range()
 */
@Injectable()
export class BufaloRepositoryDrizzle {
  constructor(private readonly databaseService: DatabaseService) {}

  /**
   * Busca búfalo completo por ID com todos os relacionamentos.
   * Equivalente ao método original findById().
   *
   * **Campos derivados expostos:**
   * - nomeRaca (via join com raca)
   * - brincoPai (via join com bufalo pai)
   * - brincoMae (via join com bufalo mae)
   * - materialGeneticoMachoNome (via join com material genético)
   * - materialGeneticoFemeaNome (via join com material genético)
   */
  async findById(id_bufalo: string) {
    try {
      const result = await this.databaseService.db.query.bufalo.findFirst({
        where: and(eq(bufalo.idBufalo, id_bufalo), isNull(bufalo.deletedAt)),
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
              idDono: true,
            },
          },
          bufalo_idPai: {
            columns: {
              idPropriedade: true,
              brinco: true,
              nome: true,
            },
          },
          bufalo_idMae: {
            columns: {
              idPropriedade: true,
              brinco: true,
              nome: true,
            },
          },
          materialgenetico_idPaiSemen: {
            columns: {
              identificador: true,
              idBufaloOrigem: true,
              idPropriedade: true,
            },
            with: {
              bufalo: {
                columns: {
                  brinco: true,
                  idPropriedade: true,
                },
              },
            },
          },
          materialgenetico_idMaeOvulo: {
            columns: {
              identificador: true,
              idBufaloOrigem: true,
              idPropriedade: true,
            },
            with: {
              bufalo: {
                columns: {
                  brinco: true,
                  idPropriedade: true,
                },
              },
            },
          },
        },
      });

      return result || null;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalo: ${error.message}`);
    }
  }

  /**
   * Busca búfalo por ID incluindo registros removidos logicamente.
   * Usado em fluxos de restore e validações de ownership com soft-delete.
   */
  async findByIdIncludingDeleted(id_bufalo: string) {
    try {
      const result = await this.databaseService.db.query.bufalo.findFirst({
        where: eq(bufalo.idBufalo, id_bufalo),
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
              idDono: true,
            },
          },
          bufalo_idPai: {
            columns: {
              idPropriedade: true,
              brinco: true,
              nome: true,
            },
          },
          bufalo_idMae: {
            columns: {
              idPropriedade: true,
              brinco: true,
              nome: true,
            },
          },
          materialgenetico_idPaiSemen: {
            columns: {
              identificador: true,
              idBufaloOrigem: true,
              idPropriedade: true,
            },
            with: {
              bufalo: {
                columns: {
                  brinco: true,
                  idPropriedade: true,
                },
              },
            },
          },
          materialgenetico_idMaeOvulo: {
            columns: {
              identificador: true,
              idBufaloOrigem: true,
              idPropriedade: true,
            },
            with: {
              bufalo: {
                columns: {
                  brinco: true,
                  idPropriedade: true,
                },
              },
            },
          },
        },
      });

      return result || null;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalo (incluindo removidos): ${error.message}`);
    }
  }

  /**
   * Busca búfalos com filtros dinâmicos e paginação.
   * Equivalente ao método original findWithFilters().
   *
   * @param filtros Objeto com filtros opcionais
   * @param pagination Paginação (offset, limit)
   * @param orderBy Ordenação (campo e direção)
   * @returns Búfalos filtrados
   */
  async findWithFilters(
    filtros: {
      id_propriedade?: string | string[];
      id_raca?: string;
      sexo?: string;
      nivel_maturidade?: string;
      status?: boolean;
      brinco?: string;
      id_grupo?: string;
      microchip?: string;
      nome?: string;
    },
    pagination: { offset: number; limit: number },
    orderBy: { field: string; ascending: boolean }[] = [
      { field: 'status', ascending: false },
      { field: 'dt_nascimento', ascending: true },
    ],
  ) {
    try {
      const db = this.databaseService.db;

      // Construir condições WHERE dinamicamente
      const conditions: any[] = [isNull(bufalo.deletedAt)];

      if (filtros.id_propriedade) {
        if (Array.isArray(filtros.id_propriedade)) {
          conditions.push(inArray(bufalo.idPropriedade, filtros.id_propriedade));
        } else {
          conditions.push(eq(bufalo.idPropriedade, filtros.id_propriedade));
        }
      }

      if (filtros.id_raca) {
        conditions.push(eq(bufalo.idRaca, filtros.id_raca));
      }

      if (filtros.sexo) {
        conditions.push(eq(bufalo.sexo, filtros.sexo));
      }

      if (filtros.nivel_maturidade) {
        conditions.push(eq(bufalo.nivelMaturidade, filtros.nivel_maturidade));
      }

      if (filtros.status !== undefined) {
        conditions.push(eq(bufalo.status, filtros.status));
      }

      if (filtros.brinco) {
        // Busca progressiva: "IZ" encontra "IZ-001", "IZ-002" mas não "BUF-IZ-001"
        conditions.push(ilike(bufalo.brinco, `${filtros.brinco}%`));
      }

      if (filtros.id_grupo) {
        conditions.push(eq(bufalo.idGrupo, filtros.id_grupo));
      }

      if (filtros.microchip) {
        conditions.push(eq(bufalo.microchip, filtros.microchip));
      }

      if (filtros.nome) {
        // Otimização: Busca apenas pelo início do nome para usar índices
        conditions.push(ilike(bufalo.nome, `${filtros.nome}%`));
      }

      // Construir ordenação dinamicamente com mapeamento explícito para evitar
      // inferência ampla de tipos do objeto de tabela do Drizzle.
      const sortableFields: Record<string, any> = {
        status: bufalo.status,
        dt_nascimento: bufalo.dtNascimento,
        dtNascimento: bufalo.dtNascimento,
        created_at: bufalo.createdAt,
        createdAt: bufalo.createdAt,
        nome: bufalo.nome,
        brinco: bufalo.brinco,
      };

      const orderByClause: any[] = [];
      for (const order of orderBy) {
        const column = sortableFields[order.field];
        if (column) {
          orderByClause.push(order.ascending ? asc(column) : desc(column));
        }
      }

      const filtro = and(...conditions);
      const variasPropriedades = Array.isArray(filtros.id_propriedade) && filtros.id_propriedade.length > 1;
      // O índice de listagem ordena cada propriedade. Quando a página combina
      // propriedades, selecione os IDs antes de carregar os relacionamentos.
      const pagina = variasPropriedades
        ? db.select({ id: bufalo.idBufalo }).from(bufalo).where(filtro)
            .orderBy(...orderByClause).limit(pagination.limit).offset(pagination.offset)
        : undefined;
      const result = await db.query.bufalo.findMany({
        where: pagina ? sql`${bufalo.idBufalo} = ANY (ARRAY(${pagina}))` : filtro,
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
            },
          },
          bufalo_idPai: {
            columns: {
              idPropriedade: true,
              brinco: true,
              nome: true,
            },
          },
          bufalo_idMae: {
            columns: {
              idPropriedade: true,
              brinco: true,
              nome: true,
            },
          },
          materialgenetico_idPaiSemen: {
            columns: {
              identificador: true,
              idBufaloOrigem: true,
              idPropriedade: true,
            },
            with: {
              bufalo: {
                columns: {
                  brinco: true,
                  idPropriedade: true,
                },
              },
            },
          },
          materialgenetico_idMaeOvulo: {
            columns: {
              identificador: true,
              idBufaloOrigem: true,
              idPropriedade: true,
            },
            with: {
              bufalo: {
                columns: {
                  brinco: true,
                  idPropriedade: true,
                },
              },
            },
          },
        },
        orderBy: orderByClause.length > 0 ? orderByClause : undefined,
        limit: pagina ? undefined : pagination.limit,
        offset: pagina ? undefined : pagination.offset,
      });

      return { data: result, error: null };
    } catch (error) {
      return { data: [], error };
    }
  }

  /**
   * Busca múltiplos búfalos ativos por seus IDs.
   *
   * @param ids Array de IDs de búfalos
   * @returns Array de búfalos encontrados
   */
  async findActiveByIds(ids: string[]) {
    if (!ids || ids.length === 0) {
      return [];
    }

    try {
      const db = this.databaseService.db;

      const result = await db.query.bufalo.findMany({
        where: and(inArray(bufalo.idBufalo, ids), isNull(bufalo.deletedAt), eq(bufalo.status, true)),
        columns: {
          idBufalo: true,
          brinco: true,
          nome: true,
          idPropriedade: true,
        },
      });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalos por IDs: ${error.message}`);
    }
  }

  /**
   * Busca múltiplos búfalos ativos por ID com dados detalhados para cenários analíticos.
   */
  async findActiveByIdsWithDetails(ids: string[]) {
    if (!ids || ids.length === 0) {
      return [];
    }

    try {
      const db = this.databaseService.db;

      const result = await db.query.bufalo.findMany({
        where: and(inArray(bufalo.idBufalo, ids), isNull(bufalo.deletedAt), eq(bufalo.status, true)),
        columns: {
          idBufalo: true,
          brinco: true,
          nome: true,
          dtNascimento: true,
          sexo: true,
        },
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
        },
      });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalos detalhados por IDs: ${error.message}`);
    }
  }

  /**
   * Busca IDs de descendentes diretos (filhos) de um búfalo.
   * Usado para validar circularidade genealógica.
   *
   * @param bufaloId ID do búfalo
   * @returns Array de IDs dos filhos
   */
  async findChildrenIds(bufaloId: string): Promise<string[]> {
    try {
      const db = this.databaseService.db;

      const result = await db.query.bufalo.findMany({
        where: and(or(eq(bufalo.idPai, bufaloId), eq(bufalo.idMae, bufaloId)), isNull(bufalo.deletedAt)),
        columns: {
          idBufalo: true,
        },
      });

      return result.map((b) => b.idBufalo);
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar descendentes: ${error.message}`);
    }
  }

  /**
   * Conta búfalos com filtros (para paginação).
   * Equivalente ao método original countWithFilters().
   */
  async countWithFilters(filtros: {
    id_propriedade?: string | string[];
    id_raca?: string;
    sexo?: string;
    nivel_maturidade?: string;
    status?: boolean;
    brinco?: string;
    id_grupo?: string;
    microchip?: string;
    nome?: string;
  }) {
    try {
      const db = this.databaseService.db;

      // Construir as mesmas condições
      const conditions: any[] = [isNull(bufalo.deletedAt)];

      if (filtros.id_propriedade) {
        if (Array.isArray(filtros.id_propriedade)) {
          conditions.push(inArray(bufalo.idPropriedade, filtros.id_propriedade));
        } else {
          conditions.push(eq(bufalo.idPropriedade, filtros.id_propriedade));
        }
      }

      if (filtros.id_raca) conditions.push(eq(bufalo.idRaca, filtros.id_raca));
      if (filtros.sexo) conditions.push(eq(bufalo.sexo, filtros.sexo));
      if (filtros.nivel_maturidade) conditions.push(eq(bufalo.nivelMaturidade, filtros.nivel_maturidade));
      if (filtros.status !== undefined) conditions.push(eq(bufalo.status, filtros.status));
      if (filtros.brinco) conditions.push(ilike(bufalo.brinco, `${filtros.brinco}%`));
      if (filtros.id_grupo) conditions.push(eq(bufalo.idGrupo, filtros.id_grupo));
      if (filtros.microchip) conditions.push(eq(bufalo.microchip, filtros.microchip));
      if (filtros.nome) conditions.push(ilike(bufalo.nome, `%${filtros.nome}%`));

      // Executar count
      const [result] = await db
        .select({ count: count() })
        .from(bufalo)
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      return { count: result.count, error: null };
    } catch (error) {
      return { count: 0, error };
    }
  }

  private mapearCriacao(data: any) {
    return {
      ...(data.id ? { idBufalo: data.id } : {}),
      nome: data.nome,
      brinco: data.brinco,
      microchip: data.microchip,
      dtNascimento: data.dt_nascimento,
      nivelMaturidade: data.nivel_maturidade,
      sexo: data.sexo,
      dataBaixa: data.data_baixa,
      status: data.status,
      motivoInativo: data.motivo_inativo,
      idRaca: data.id_raca,
      idPropriedade: data.id_propriedade,
      idGrupo: data.id_grupo,
      origem: data.origem,
      brincoOriginal: data.brinco_original,
      registroProv: data.registro_prov,
      registroDef: data.registro_def,
      categoria: data.categoria,
      idPai: data.id_pai,
      idMae: data.id_mae,
      idPaiSemen: data.id_pai_semen,
      idMaeOvulo: data.id_mae_ovulo,
    };
  }

  async criarLotePlanilha(idPropriedade: string, dados: any[]): Promise<string[]> {
    const registros = dados.map(dado => this.mapearCriacao(dado));
    const grupos = [...new Set(registros.flatMap(({ idGrupo }) => typeof idGrupo === 'string' ? [idGrupo] : []))];
    return this.databaseService.db.transaction(async tx => {
      if (grupos.length) {
        const encontrados = await tx.select({ id: grupo.idGrupo }).from(grupo)
          .where(and(eq(grupo.idPropriedade, idPropriedade), isNull(grupo.deletedAt), inArray(grupo.idGrupo, grupos)))
          .orderBy(asc(grupo.idGrupo)).for('share');
        if (encontrados.length !== grupos.length) throw new BadRequestException('idGrupo não pertence à propriedade.');
      }
      const criados = await tx.insert(bufalo).values(registros).onConflictDoNothing().returning({ brinco: bufalo.brinco });
      return criados.flatMap(({ brinco }) => brinco ? [brinco] : []);
    });
  }

  /**
   * Cria novo búfalo.
   * Equivalente ao método original create().
   *
   * **Mapeamento explícito snake_case → camelCase** (Issue #7)
   */
  async create(data: any) {
    try {
      const db = this.databaseService.db;

      // Mapeia snake_case (DTO) → camelCase (schema)
      const mappedData = this.mapearCriacao(data);

      const result = await db.insert(bufalo).values(mappedData).returning();
      const novoBufalo = result[0];

      return novoBufalo;
    } catch (error) {
      this.tratarBrincoDuplicado(error);
      throw new InternalServerErrorException(`Erro ao criar búfalo: ${error.message}`);
    }
  }

  /**
   * Atualiza búfalo por ID.
   * Equivalente ao método original update().
   *
   * **Mapeamento explícito snake_case → camelCase** (Issue #7)
   */
  async update(id_bufalo: string, data: any) {
    try {
      const db = this.databaseService.db;

      // Mapeia snake_case (DTO) → camelCase (schema), apenas campos fornecidos
      const mappedData: any = {};

      if (data.nome !== undefined) mappedData.nome = data.nome;
      if (data.brinco !== undefined) mappedData.brinco = data.brinco;
      if (data.microchip !== undefined) mappedData.microchip = data.microchip;
      if (data.dt_nascimento !== undefined) mappedData.dtNascimento = data.dt_nascimento;
      if (data.nivelMaturidade !== undefined) mappedData.nivelMaturidade = data.nivelMaturidade;
      if (data.sexo !== undefined) mappedData.sexo = data.sexo;
      if (data.data_baixa !== undefined) mappedData.dataBaixa = data.data_baixa;
      if (data.status !== undefined) mappedData.status = data.status;
      if (data.motivo_inativo !== undefined) mappedData.motivoInativo = data.motivo_inativo;
      if (data.id_raca !== undefined) mappedData.idRaca = data.id_raca;
      if (data.idGrupo !== undefined) mappedData.idGrupo = data.idGrupo;
      if (data.origem !== undefined) mappedData.origem = data.origem;
      if (data.brinco_original !== undefined) mappedData.brincoOriginal = data.brinco_original;
      if (data.registro_prov !== undefined) mappedData.registroProv = data.registro_prov;
      if (data.registro_def !== undefined) mappedData.registroDef = data.registro_def;
      if (data.categoria !== undefined) mappedData.categoria = data.categoria;
      if (data.idPai !== undefined) mappedData.idPai = data.idPai;
      if (data.idMae !== undefined) mappedData.idMae = data.idMae;
      if (data.id_pai_semen !== undefined) mappedData.idPaiSemen = data.id_pai_semen;
      if (data.id_mae_ovulo !== undefined) mappedData.idMaeOvulo = data.id_mae_ovulo;

      mappedData.updatedAt = new Date().toISOString();

      const [result] = await db.update(bufalo).set(mappedData).where(eq(bufalo.idBufalo, id_bufalo)).returning();

      if (!result) {
        throw new InternalServerErrorException('Búfalo não encontrado');
      }

      return result;
    } catch (error) {
      this.tratarBrincoDuplicado(error);
      throw new InternalServerErrorException(`Erro ao atualizar búfalo: ${error.message}`);
    }
  }

  /**
   * Busca búfalo por microchip em propriedades específicas.
   * Equivalente ao método original findByMicrochip().
   */
  async findByMicrochip(microchip: string, id_propriedades: string[]) {
    try {
      const result = await this.databaseService.db.query.bufalo.findFirst({
        where: and(eq(bufalo.microchip, microchip), inArray(bufalo.idPropriedade, id_propriedades)),
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
            },
          },
        },
      });

      return result || null;
    } catch (error) {
      return { data: null, error };
    }
  }

  async animaisNaPropriedade(ids: string[], idPropriedade: string) {
    return this.databaseService.db.select({ id: bufalo.idBufalo }).from(bufalo)
      .where(and(inArray(bufalo.idBufalo, ids), eq(bufalo.idPropriedade, idPropriedade), isNull(bufalo.deletedAt)));
  }

  async materiaisNaPropriedade(ids: string[], idPropriedade: string) {
    return this.databaseService.db.select({ id: materialgenetico.idMaterial }).from(materialgenetico)
      .leftJoin(bufalo, eq(materialgenetico.idBufaloOrigem, bufalo.idBufalo))
      .where(and(inArray(materialgenetico.idMaterial, ids), eq(materialgenetico.idPropriedade, idPropriedade),
        isNull(materialgenetico.deletedAt), or(isNull(materialgenetico.idBufaloOrigem), eq(bufalo.idPropriedade, idPropriedade))));
  }

  async alterarGrupoEmLote(ids: string[], idGrupo: string, idPropriedade: string) {
    return this.databaseService.db.transaction(async (tx) => {
      const [destino] = await tx.select({ id: grupo.idGrupo }).from(grupo)
        .where(and(eq(grupo.idGrupo, idGrupo), eq(grupo.idPropriedade, idPropriedade), isNull(grupo.deletedAt)))
        .for('share');
      if (!destino) throw new BadRequestException('Grupo indisponível para esta propriedade.');

      const registros = await tx.update(bufalo).set({ idGrupo, updatedAt: new Date().toISOString() })
        .where(and(inArray(bufalo.idBufalo, ids), eq(bufalo.idPropriedade, idPropriedade), isNull(bufalo.deletedAt)))
        .returning();
      if (registros.length !== ids.length) {
        throw new BadRequestException('Todos os búfalos devem pertencer à propriedade do grupo.');
      }
      return registros;
    });
  }

  /**
   * Atualiza múltiplos búfalos em lote.
   * Equivalente ao método original updateMany().
   */
  async updateMany(ids: string[], data: Pick<typeof bufalo.$inferInsert, 'nivelMaturidade'>, idPropriedade?: string) {
    try {
      const db = this.databaseService.db;

      const updateData = {
        ...data,
        updatedAt: new Date().toISOString(),
      };

      const result = await db.update(bufalo).set(updateData).where(and(
        inArray(bufalo.idBufalo, ids), eq(bufalo.status, true), isNull(bufalo.deletedAt),
        idPropriedade ? and(eq(bufalo.idPropriedade, idPropriedade), this.propriedadeAtivaDoAnimal()) : undefined,
      )).returning({ idBufalo: bufalo.idBufalo });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao atualizar búfalos em lote: ${error.message}`);
    }
  }

  /**
   * Remove búfalo por ID (soft delete).
   * Equivalente ao método original delete().
   */
  async delete(id_bufalo: string) {
    try {
      const db = this.databaseService.db;

      const deleted = await db.delete(bufalo).where(eq(bufalo.idBufalo, id_bufalo)).returning();
      const result = deleted[0];

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao deletar búfalo: ${error.message}`);
    }
  }

  /**
   * Verifica se búfalo tem descendentes (filhos).
   * Equivalente ao método original hasOffspring().
   */
  async hasOffspring(id_bufalo: string): Promise<boolean> {
    try {
      const db = this.databaseService.db;

      const [result] = await db
        .select({ count: count() })
        .from(bufalo)
        .where(or(eq(bufalo.idPai, id_bufalo), eq(bufalo.idMae, id_bufalo)))
        .limit(1);

      return result.count > 0;
    } catch (error) {
      return false;
    }
  }

  /**
   * Busca búfalos por ID do pai.
   * Equivalente ao método original findByPai().
   */
  async findByPai(id_pai: string) {
    try {
      const result = await this.databaseService.db.query.bufalo.findMany({
        where: eq(bufalo.idPai, id_pai),
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
            },
          },
        },
      });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalos por pai: ${error.message}`);
    }
  }

  /**
   * Busca búfalos por ID da mãe.
   * Equivalente ao método original findByMae().
   */
  async findByMae(id_mae: string) {
    try {
      const result = await this.databaseService.db.query.bufalo.findMany({
        where: eq(bufalo.idMae, id_mae),
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
            },
          },
        },
      });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalos por mãe: ${error.message}`);
    }
  }

  /**
   * Soft delete: marca búfalo como removido
   */
  async softDelete(id_bufalo: string) {
    try {
      const db = this.databaseService.db;

      const [result] = await db.update(bufalo).set({ deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).where(eq(bufalo.idBufalo, id_bufalo)).returning();

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao remover búfalo: ${error.message}`);
    }
  }

  /**
   * Restaura búfalo removido logicamente
   */
  async restore(id_bufalo: string) {
    try {
      const db = this.databaseService.db;

      const [result] = await db.update(bufalo).set({ deletedAt: null, updatedAt: new Date().toISOString() }).where(eq(bufalo.idBufalo, id_bufalo)).returning();

      return result;
    } catch (error) {
      this.tratarBrincoDuplicado(error);
      throw new InternalServerErrorException(`Erro ao restaurar búfalo: ${error.message}`);
    }
  }

  /**
   * Busca todos os búfalos incluindo os removidos
   */
  async findAllWithDeleted(propriedadesUsuario: string[]) {
    try {
      const result = await this.databaseService.db.query.bufalo.findMany({
        where: inArray(bufalo.idPropriedade, propriedadesUsuario),
        with: {
          raca: {
            columns: {
              nome: true,
              descricao: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
        },
        orderBy: [desc(bufalo.deletedAt), desc(bufalo.dtNascimento)],
      });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalos: ${error.message}`);
    }
  }

  /**
   * Busca búfalos por categoria ABCB
   */
  async findByCategoria(categoria: string, propriedadesUsuario: string[]) {
    try {
      const result = await this.databaseService.db.query.bufalo.findMany({
        where: and(
          eq(bufalo.categoria, categoria),
          inArray(bufalo.idPropriedade, propriedadesUsuario),
          isNull(bufalo.deletedAt),
          eq(bufalo.status, true),
        ),
        with: {
          raca: {
            columns: {
              nome: true,
            },
          },
          grupo: {
            columns: {
              nomeGrupo: true,
              idPropriedade: true,
            },
          },
          propriedade: {
            columns: {
              nome: true,
            },
          },
        },
        orderBy: [asc(bufalo.nome)],
      });

      return result;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao buscar búfalos por categoria: ${error.message}`);
    }
  }

  /**
   * Inativa um búfalo com data e motivo específicos.
   *
   * **Responsabilidades:**
   * - Atualizar status para false
   * - Registrar data_baixa e motivo_inativo
   * - Atualizar timestamp de updated_at
   *
   * **Validações de negócio (feitas no Service):**
   * - Búfalo existe
   * - Búfalo está ativo
   * - Data de baixa não é anterior à data de nascimento
   *
   * @param id_bufalo UUID do búfalo
   * @param data_baixa Data da baixa/inativação
   * @param motivo_inativo Motivo da inativação
   * @returns Búfalo inativado com todos os dados atualizados
   * @throws InternalServerErrorException se houver erro na query
   */
  async inativar(id_bufalo: string, data_baixa: Date, motivo_inativo: string) {
    try {
      const [bufaloInativado] = await this.databaseService.db
        .update(bufalo)
        .set({
          status: false,
          dataBaixa: data_baixa.toISOString(),
          motivoInativo: motivo_inativo,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(bufalo.idBufalo, id_bufalo))
        .returning();

      if (!bufaloInativado) {
        throw new InternalServerErrorException('Búfalo não encontrado após atualização');
      }

      return bufaloInativado;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao inativar búfalo: ${error.message}`);
    }
  }

  /**
   * Reativa um búfalo inativado (remove data e motivo de baixa).
   *
   * **Responsabilidades:**
   * - Atualizar status para true
   * - Limpar data_baixa e motivo_inativo
   * - Atualizar timestamp de updated_at
   *
   * **Validações de negócio (feitas no Service):**
   * - Búfalo existe
   * - Búfalo está inativo
   *
   * @param id_bufalo UUID do búfalo
   * @returns Búfalo reativado com todos os dados atualizados
   * @throws InternalServerErrorException se houver erro na query
   */
  async reativar(id_bufalo: string) {
    try {
      const [bufaloReativado] = await this.databaseService.db
        .update(bufalo)
        .set({
          status: true,
          dataBaixa: null,
          motivoInativo: null,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(bufalo.idBufalo, id_bufalo))
        .returning();

      if (!bufaloReativado) {
        throw new InternalServerErrorException('Búfalo não encontrado após atualização');
      }

      return bufaloReativado;
    } catch (error) {
      throw new InternalServerErrorException(`Erro ao reativar búfalo: ${error.message}`);
    }
  }

  private tratarBrincoDuplicado(error: unknown) {
    if (typeof error !== 'object' || error === null) return;
    const falha = error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } };
    const origem = falha.cause ?? falha;
    if (origem.code === '23505' && origem.constraint === 'ux_bufalo_brinco_propriedade_ativo') {
      throw new BrincoEmUsoException();
    }
  }

  private propriedadeAtivaDoAnimal() {
    return exists(this.databaseService.db.select({ id: propriedade.idPropriedade }).from(propriedade)
      .where(and(eq(propriedade.idPropriedade, bufalo.idPropriedade), isNull(propriedade.deletedAt))));
  }

  async listarPropriedadesAtivasParaMaturidade() {
    return this.databaseService.listarPropriedadesParaJobs();
  }

  async paginaParaMaturidade(idPropriedade: string, depois?: string) {
    return this.databaseService.db.select({
      idBufalo: bufalo.idBufalo,
      dtNascimento: bufalo.dtNascimento,
      sexo: bufalo.sexo,
      status: bufalo.status,
      nivelMaturidade: bufalo.nivelMaturidade,
    }).from(bufalo).where(and(eq(bufalo.idPropriedade, idPropriedade), eq(bufalo.status, true), isNull(bufalo.deletedAt),
      this.propriedadeAtivaDoAnimal(), depois ? gt(bufalo.idBufalo, depois) : undefined))
      .orderBy(asc(bufalo.idBufalo)).limit(1000);
  }
}
