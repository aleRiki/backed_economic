import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ActiveUserInterface } from 'src/common/interfaces/active-user.interface';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { Role } from '../enums/role.enum';

/** Guard global; se ejecuta después de AuthGuard. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRole = this.reflector.getAllAndOverride<Role | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRole) return true;

    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: ActiveUserInterface }>();
    return user?.role === Role.ADMIN || user?.role === requiredRole;
  }
}
