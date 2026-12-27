import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, type AppRole } from './roles.decorator';
import { assertRole, RolesGuard } from './roles.guard';

function makeContext(user: { role?: string } | undefined): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('assertRole', () => {
  it('allows any matching role and rejects missing/wrong users fail-closed', () => {
    expect(() => assertRole({ role: 'ADMIN' }, 'ADMIN')).not.toThrow();
    expect(() => assertRole({ role: 'DEALER_MANAGER' }, 'ADMIN', 'DEALER_MANAGER')).not.toThrow();
    expect(() => assertRole(undefined, 'ADMIN')).toThrow(ForbiddenException);
    expect(() => assertRole(null, 'ADMIN')).toThrow(ForbiddenException);
    expect(() => assertRole({}, 'ADMIN')).toThrow(ForbiddenException);
    expect(() => assertRole({ role: 'CUSTOMER' }, 'ADMIN')).toThrow(ForbiddenException);
    expect(() => assertRole({ role: 'SELLER' }, 'ADMIN', 'DEALER_MANAGER')).toThrow(ForbiddenException);
  });
});

describe('RolesGuard', () => {
  it('allows when no @Roles metadata is set', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(makeContext(undefined))).toBe(true);
  });

  it('allows when user.role matches handler/class metadata', () => {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => (key === ROLES_KEY ? (['ADMIN', 'DEALER_MANAGER'] as AppRole[]) : undefined)),
    } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(makeContext({ role: 'ADMIN' }))).toBe(true);
    expect(guard.canActivate(makeContext({ role: 'DEALER_MANAGER' }))).toBe(true);
  });

  it('rejects missing user or unauthorized role with 403', () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(['ADMIN'] as AppRole[]) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(() => guard.canActivate(makeContext(undefined))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeContext({ role: 'CUSTOMER' }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(makeContext({ role: 'SELLER' }))).toThrow(ForbiddenException);
  });

  it('checks handler metadata before class metadata via getAllAndOverride', () => {
    const getAllAndOverride = jest.fn().mockReturnValue(['ADMIN']);
    const reflector = { getAllAndOverride } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    const ctx = makeContext({ role: 'ADMIN' });
    expect(guard.canActivate(ctx)).toBe(true);
    expect(getAllAndOverride).toHaveBeenCalledWith(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
  });
});
