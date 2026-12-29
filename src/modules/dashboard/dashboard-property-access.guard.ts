import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { AuthHelperService } from '../../core/services/auth-helper.service';

import { contextoOrganizacao } from '../../core/organizacao/contexto-organizacao';

@Injectable()
export class DashboardPropertyAccessGuard implements CanActivate {
  constructor(private readonly authHelper: AuthHelperService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const propriedadeId = request.params.id_propriedade;
    if (!propriedadeId) throw new NotFoundException('Propriedade não informada.');
    const userId = await this.authHelper.getUserId(request.user);
    const autorizar = () => this.authHelper.validatePropriedadeAccess(userId, propriedadeId);
    if (request.organizacao) {
      await contextoOrganizacao.run(request.organizacao, autorizar);
    } else {
      await autorizar();
    }
    return true;
  }
}
