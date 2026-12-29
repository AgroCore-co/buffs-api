import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { DashboardController } from './dashboard.controller';
import { DashboardPropertyAccessGuard } from './dashboard-property-access.guard';
import { NotFoundException } from '@nestjs/common';

describe('Acesso ao dashboard', () => {
  it('executa guard de acesso à propriedade nas rotas do dashboard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, DashboardController) as Array<{ name: string }>;
    expect(guards.map((guard) => guard.name)).toContain('DashboardPropertyAccessGuard');
  });

  it('bloqueia acesso quando a propriedade não pertence ao escopo do usuário', async () => {
    const auth = { getUserId: jest.fn().mockResolvedValue('usuario'), validatePropriedadeAccess: jest.fn().mockRejectedValue(new NotFoundException()) };
    const guard = new DashboardPropertyAccessGuard(auth as any, {} as any);
    const context = { switchToHttp: () => ({ getRequest: () => ({ user: { sub: 'auth' }, params: { id_propriedade: 'outra' } }) }) };
    await expect(guard.canActivate(context as any)).rejects.toBeInstanceOf(NotFoundException);
    expect(auth.validatePropriedadeAccess).toHaveBeenCalledWith('usuario', 'outra');
  });
});
