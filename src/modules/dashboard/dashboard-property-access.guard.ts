import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { AuthHelperService } from '../../core/services/auth-helper.service';

@Injectable()
export class DashboardPropertyAccessGuard implements CanActivate {
  constructor(private readonly authHelper: AuthHelperService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const propriedadeId = request.params.id_propriedade;
    if (!propriedadeId) throw new NotFoundException('Propriedade não informada.');
    const userId = await this.authHelper.getUserId(request.user);
    await this.authHelper.validatePropriedadeAccess(userId, propriedadeId);
    return true;
  }
}
