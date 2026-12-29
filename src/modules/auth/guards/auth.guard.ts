import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { DatabaseService } from '../../../core/database/database.service';
import { FORA_DO_ESCOPO_ORGANIZACAO } from '../../../core/organizacao/contexto-organizacao';
import { EscopoOrganizacaoService } from '../../../core/organizacao/escopo-organizacao.service';

@Injectable()
export class SupabaseAuthGuard extends AuthGuard('jwt') {
  constructor(
    private readonly escopo: EscopoOrganizacaoService,
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const foraDoEscopo = this.reflector.getAllAndOverride<boolean>(FORA_DO_ESCOPO_ORGANIZACAO, [context.getHandler(), context.getClass()]);
    if (!foraDoEscopo) {
      const req = context.switchToHttp().getRequest();
      const idUsuario: string = req.user.id_usuario;
      req.organizacao = await this.database.executarComoUsuario({ idUsuario, idOrganizacao: null },
        () => this.escopo.resolver(idUsuario, req.headers['x-organizacao-id']));
    }
    return true;
  }
}
