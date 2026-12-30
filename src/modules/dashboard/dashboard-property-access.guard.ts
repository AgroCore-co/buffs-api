import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../core/database/database.service';
import { AuthHelperService } from '../../core/services/auth-helper.service';

import { contextoOrganizacao } from '../../core/organizacao/contexto-organizacao';

@Injectable()
export class DashboardPropertyAccessGuard implements CanActivate {
  constructor(private readonly authHelper: AuthHelperService, private readonly database: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const propriedadeId = request.params.id_propriedade;
    if (!propriedadeId) throw new NotFoundException('Propriedade não informada.');
    const autorizar = async () => {
      const userId = await this.authHelper.getUserId(request.user);
      await this.authHelper.validatePropriedadeAccess(userId, propriedadeId);
    };
    if (request.organizacao) {
      await contextoOrganizacao.run(request.organizacao, () => this.database.executarComoUsuario(request.organizacao, autorizar));
    } else {
      await autorizar();
    }
    return true;
  }
}
