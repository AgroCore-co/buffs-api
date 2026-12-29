import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { ContextoOrganizacao, contextoOrganizacao } from './contexto-organizacao';

@Injectable()
export class ContextoOrganizacaoInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    const { organizacao } = context.switchToHttp().getRequest<{ organizacao?: ContextoOrganizacao }>();
    if (!organizacao) return next.handle();

    return new Observable(subscriber =>
      contextoOrganizacao.run(organizacao, () => next.handle().subscribe(subscriber)),
    );
  }
}
