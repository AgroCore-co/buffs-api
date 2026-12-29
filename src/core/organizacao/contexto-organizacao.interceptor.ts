import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { defer, lastValueFrom } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import { ContextoOrganizacao, contextoOrganizacao } from './contexto-organizacao';

@Injectable()
export class ContextoOrganizacaoInterceptor implements NestInterceptor {
  constructor(private readonly database: DatabaseService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const { organizacao, user } = context.switchToHttp()
      .getRequest<{ organizacao?: ContextoOrganizacao; user?: { id_usuario?: string } }>();
    const executar = () => lastValueFrom(next.handle(), { defaultValue: undefined });
    if (organizacao) {
      return defer(() => contextoOrganizacao.run(organizacao, () => this.database.executarComoUsuario(organizacao, executar)));
    }
    const idUsuario = user?.id_usuario;
    if (idUsuario) {
      return defer(() => this.database.executarComoUsuario({ idUsuario, idOrganizacao: null }, executar));
    }
    return next.handle();
  }
}
