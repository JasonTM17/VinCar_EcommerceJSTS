import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, type AppRole } from './roles.decorator';

/**
 * Fail-closed role assertion usable both inside `RolesGuard` and inside
 * controller methods as defense in depth (including direct unit-test calls).
 */
export function assertRole(user: { role?: string } | null | undefined, ...roles: AppRole[]): void {
  if (!user?.role || !roles.includes(user.role as AppRole)) {
    throw new ForbiddenException('Admin only');
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<AppRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;
    const req = context.switchToHttp().getRequest();
    assertRole(req?.user as { role?: string } | undefined, ...required);
    return true;
  }
}
