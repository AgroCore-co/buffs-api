import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { inArray } from 'drizzle-orm';
import { DatabaseService } from '../../src/core/database/database.service';
import { bufalo, endereco, propriedade, usuariopropriedade } from '../../src/database/schema';

/**
 * Helper para setup de testes E2E
 *
 * **Responsabilidades:**
 * - Autenticação (obter JWT token)
 * - Criar dados de teste
 * - Limpar dados após testes
 * - Utilitários comuns
 */

export interface TestUser {
  email: string;
  password: string;
  nome: string;
  telefone: string;
  token?: string;
  userId?: string;
  idUsuario?: string;
}

export class TestSetup {
  static createdResources: {
    bufalos: string[];
    propriedades: string[];
    racas: string[];
    grupos: string[];
    enderecos: string[];
    usuarios: { idUsuario: string; token: string }[];
  } = {
    bufalos: [],
    propriedades: [],
    racas: [],
    grupos: [],
    enderecos: [],
    usuarios: [],
  };

  /**
   * Cria um usuário de teste e faz login
   */
  static async createAuthenticatedUser(app: INestApplication): Promise<TestUser> {
    const timestamp = Date.now();
    const testUser: TestUser = {
      email: `test.e2e.${timestamp}@example.com`,
      password: 'Test@123456',
      nome: 'Usuário Teste E2E',
      telefone: '11999999999',
    };

    try {
      console.log('🔐 Tentando criar usuário de teste:', testUser.email);

      // Tenta criar usuário via Supabase Auth (endpoint para proprietário)
      const signupResponse = await request(app.getHttpServer()).post('/auth/signup-proprietario').send({
        email: testUser.email,
        password: testUser.password,
        nome: testUser.nome,
        telefone: testUser.telefone,
      });

      console.log('📝 Resposta do signup:', signupResponse.status, signupResponse.body);

      if (signupResponse.status === 201 || signupResponse.status === 200) {
        // Login para obter token
        const loginResponse = await request(app.getHttpServer()).post('/auth/signin').send({
          email: testUser.email,
          password: testUser.password,
        });

        console.log('🔑 Resposta do signin:', loginResponse.status, loginResponse.body);

        testUser.token = loginResponse.body.access_token;
        testUser.userId = loginResponse.body.user?.id;

        if (testUser.token) {
          const profileResponse = await request(app.getHttpServer())
            .get('/usuarios/me')
            .set('Authorization', `Bearer ${testUser.token}`);

          if (profileResponse.status === 200) {
            const idUsuario = profileResponse.body?.id_usuario || profileResponse.body?.idUsuario || profileResponse.body?.id;
            if (idUsuario) {
              testUser.idUsuario = idUsuario;
              this.createdResources.usuarios.push({ idUsuario, token: testUser.token });
            }
          }
        }

        console.log('✅ Usuário autenticado:', { email: testUser.email, hasToken: !!testUser.token });
      }
    } catch (error) {
      console.error('❌ Erro ao criar usuário de teste:', error);
    }

    return testUser;
  }

  /**
   * Cria uma propriedade de teste
   */
  static async createTestPropriedade(app: INestApplication, token: string): Promise<string | null> {
    try {
      // Primeiro cria um endereço
      const enderecoResponse = await request(app.getHttpServer()).post('/enderecos').set('Authorization', `Bearer ${token}`).send({
        pais: 'Brasil',
        estado: 'SP',
        cidade: 'São Paulo',
        cep: '01310-000',
        rua: 'Avenida Paulista',
        numero: '1000',
      });

      console.log('📍 Resposta do endereço:', enderecoResponse.status, enderecoResponse.body);

      if (enderecoResponse.status !== 201) {
        console.error('❌ Falha ao criar endereço');
        return null;
      }

      const idEndereco = enderecoResponse.body.idEndereco || enderecoResponse.body.id_endereco || enderecoResponse.body.id;
      this.createdResources.enderecos.push(idEndereco);

      // Cria a propriedade
      const propriedadeData = {
        nome: 'Fazenda Teste E2E',
        cnpj: '12.345.678/0001-90',
        idEndereco,
        p_abcb: false,
        tipoManejo: 'P',
      };

      console.log('🏠 Criando propriedade com dados:', propriedadeData);

      const propriedadeResponse = await request(app.getHttpServer())
        .post('/propriedades')
        .set('Authorization', `Bearer ${token}`)
        .send(propriedadeData);

      console.log('🏠 Resposta da propriedade:', propriedadeResponse.status, propriedadeResponse.body);

      if (propriedadeResponse.status !== 201) {
        console.error('❌ Falha ao criar propriedade');
        return null;
      }

      const propriedadeId = propriedadeResponse.body.idPropriedade || propriedadeResponse.body.id_propriedade || propriedadeResponse.body.id;
      this.createdResources.propriedades.push(propriedadeId);
      return propriedadeId;
    } catch (error) {
      console.error('Erro ao criar propriedade de teste:', error);
      return null;
    }
  }

  /**
   * Cria uma raça de teste
   */
  static async createTestRaca(app: INestApplication, token: string): Promise<string | null> {
    try {
      const timestamp = Date.now();
      const response = await request(app.getHttpServer())
        .post('/racas')
        .set('Authorization', `Bearer ${token}`)
        .send({
          nome: `Murrah Teste ${timestamp}`,
        });

      console.log('🐃 Resposta da raça:', response.status, response.body);

      if (response.status !== 201) {
        console.error('❌ Falha ao criar raça');
        return null;
      }

      const racaId = response.body.idRaca || response.body.id_raca || response.body.id;
      this.createdResources.racas.push(racaId);
      return racaId;
    } catch (error) {
      console.error('Erro ao criar raça de teste:', error);
      return null;
    }
  }

  /**
   * Cria um búfalo de teste
   */
  static async createTestBufalo(
    app: INestApplication,
    token: string,
    data: {
      nome: string;
      sexo: 'M' | 'F';
      dtNascimento: string;
      idPropriedade: string;
      idRaca: string;
      idPai?: string;
      idMae?: string;
    },
  ): Promise<any> {
    try {
      const response = await request(app.getHttpServer()).post('/bufalos').set('Authorization', `Bearer ${token}`).send(data).expect(201);

      const bufaloId = response.body.idBufalo || response.body.id;
      this.createdResources.bufalos.push(bufaloId);
      return response.body;
    } catch (error) {
      console.error('Erro ao criar búfalo de teste:', error);
      return null;
    }
  }

  /**
   * Limpa todos os recursos criados durante os testes
   */
  static async cleanup(app: INestApplication, token: string): Promise<void> {
    const databaseService = app.get(DatabaseService, { strict: false });

    // Hard delete de búfalos para liberar FKs da propriedade
    if (databaseService && this.createdResources.bufalos.length > 0) {
      try {
        await databaseService.db
          .delete(bufalo)
          .where(inArray(bufalo.idBufalo, this.createdResources.bufalos));
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    if (databaseService && this.createdResources.propriedades.length > 0) {
      try {
        await databaseService.db
          .delete(usuariopropriedade)
          .where(inArray(usuariopropriedade.idPropriedade, this.createdResources.propriedades));
      } catch (error) {
        // Ignora erros de limpeza
      }

      try {
        await databaseService.db
          .delete(propriedade)
          .where(inArray(propriedade.idPropriedade, this.createdResources.propriedades));
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    if (databaseService && this.createdResources.enderecos.length > 0) {
      try {
        await databaseService.db
          .delete(endereco)
          .where(inArray(endereco.idEndereco, this.createdResources.enderecos));
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    // Limpa búfalos
    for (const bufaloId of this.createdResources.bufalos) {
      try {
        await request(app.getHttpServer()).delete(`/bufalos/${bufaloId}`).set('Authorization', `Bearer ${token}`);
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    // Limpa propriedades
    for (const propId of this.createdResources.propriedades) {
      try {
        await request(app.getHttpServer()).delete(`/propriedades/${propId}`).set('Authorization', `Bearer ${token}`);
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    // Limpa raças
    for (const racaId of this.createdResources.racas) {
      try {
        await request(app.getHttpServer()).delete(`/racas/${racaId}`).set('Authorization', `Bearer ${token}`);
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    // Limpa endereços
    for (const enderecoId of this.createdResources.enderecos) {
      try {
        await request(app.getHttpServer()).delete(`/enderecos/${enderecoId}`).set('Authorization', `Bearer ${token}`);
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    for (const user of this.createdResources.usuarios) {
      try {
        await request(app.getHttpServer())
          .delete(`/usuarios/${user.idUsuario}`)
          .set('Authorization', `Bearer ${user.token}`);
      } catch (error) {
        // Ignora erros de limpeza
      }
    }

    // Reseta arrays
    this.createdResources = {
      bufalos: [],
      propriedades: [],
      racas: [],
      grupos: [],
      enderecos: [],
      usuarios: [],
    };
  }

  static async deleteAuthenticatedUser(app: INestApplication, token: string): Promise<void> {
    try {
      const profileResponse = await request(app.getHttpServer()).get('/usuarios/me').set('Authorization', `Bearer ${token}`);
      if (profileResponse.status !== 200) {
        return;
      }

      const idUsuario = profileResponse.body?.id_usuario || profileResponse.body?.idUsuario || profileResponse.body?.id;
      if (!idUsuario) {
        return;
      }

      await request(app.getHttpServer()).delete(`/usuarios/${idUsuario}`).set('Authorization', `Bearer ${token}`);
    } catch (error) {
      // Ignora erros de limpeza
    }
  }

  /**
   * Aguarda um tempo (útil para testes de cache)
   */
  static async wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
