import { HttpService } from '@nestjs/axios';
import { BadGatewayException, ForbiddenException, HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, isNull } from 'drizzle-orm';
import { firstValueFrom, timeout } from 'rxjs';
import { propriedade } from '../../database/schema';
import { DatabaseService } from '../database/database.service';

interface ConsultaIa {
  rota: `/${string}`;
  usuario: string;
  propriedade: string;
  corpo?: Record<string, unknown>;
  params?: Record<string, string | number | boolean>;
  timeoutMs?: number;
  validar?: (dados: Record<string, unknown>) => boolean;
}

@Injectable()
export class IaClient {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
  ) {}

  async consultar<T>(consulta: ConsultaIa): Promise<T> {
    if (!consulta.usuario) throw new ForbiddenException('Identidade obrigatória para consultar a IA.');
    const fazenda = await this.database.db.query.propriedade.findFirst({
      columns: { idOrganizacao: true },
      where: and(eq(propriedade.idPropriedade, consulta.propriedade), isNull(propriedade.deletedAt)),
    });
    if (!fazenda?.idOrganizacao) throw new ForbiddenException('Sem acesso à propriedade.');
    const chave = this.config.get<string>('IA_INTERNAL_KEY');
    if (!chave) throw new ServiceUnavailableException('Serviço de IA indisponível.');

    const base = this.config.get<string>('IA_API_URL')?.trim() || 'http://localhost:8000';
    const url = base.replace(/\/+$/, '') + consulta.rota;
    const prazo = consulta.timeoutMs ?? 30000;
    const opcoes = {
      headers: {
        'x-internal-key': chave,
        'x-user-id': consulta.usuario,
        'x-organizacao-id': fazenda.idOrganizacao,
        'x-propriedade-id': consulta.propriedade,
      },
      params: consulta.params,
      timeout: prazo,
      maxRedirects: 0,
    };

    let dados: unknown;
    try {
      const requisicao = consulta.corpo ? this.http.post(url, consulta.corpo, opcoes) : this.http.get(url, opcoes);
      dados = (await firstValueFrom(requisicao.pipe(timeout(prazo)))).data;
    } catch (erro) {
      const status = (erro as { response?: { status?: number } })?.response?.status;
      if (status && [400, 401, 403, 404, 422].includes(status)) {
        throw new HttpException('O serviço de IA recusou a consulta.', status);
      }
      if (status && status < 500) throw new BadGatewayException('Resposta inválida do serviço de IA.');
      throw new ServiceUnavailableException('Serviço de IA indisponível.');
    }
    if (!dados || typeof dados !== 'object' || Array.isArray(dados) ||
        (consulta.validar && !consulta.validar(dados as Record<string, unknown>))) {
      throw new BadGatewayException('Resposta inválida do serviço de IA.');
    }
    return dados as T;
  }
}
