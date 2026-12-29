import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { defer, lastValueFrom } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import { ContextoOrganizacao, contextoOrganizacao } from './contexto-organizacao';

@Injectable()
export class ContextoOrganizacaoInterceptor implements NestInterceptor {
  constructor(private readonly database: DatabaseService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const { organizacao } = context.switchToHttp().getRequest<{ organizacao?: ContextoOrganizacao }>();
    if (!organizacao) return next.handle();

    return defer(() => contextoOrganizacao.run(organizacao, () =>
      this.database.executarComoUsuario(organizacao, () => lastValueFrom(next.handle(), { defaultValue: undefined })),
    ));
  }
}
