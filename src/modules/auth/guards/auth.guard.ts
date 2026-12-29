import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { FORA_DO_ESCOPO_ORGANIZACAO } from '../../../core/organizacao/contexto-organizacao';
import { EscopoOrganizacaoService } from '../../../core/organizacao/escopo-organizacao.service';

@Injectable()
export class SupabaseAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly escopo: EscopoOrganizacaoService, private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const foraDoEscopo = this.reflector.getAllAndOverride<boolean>(FORA_DO_ESCOPO_ORGANIZACAO, [context.getHandler(), context.getClass()]);
    if (!foraDoEscopo) {
      const req = context.switchToHttp().getRequest();
      req.organizacao = await this.escopo.resolver(req.user.id_usuario, req.headers['x-organizacao-id']);
    }
    return true;
  }
}
