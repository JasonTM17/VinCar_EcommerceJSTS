import { ExecutionContext, UnauthorizedException } from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';

import type { PrismaService } from '../prisma/prisma.service';
import { AuthGuard } from './auth.guard';

describe('AuthGuard', () => {
  const verify = jest.fn();
  const findUnique = jest.fn();
  const prisma = { user: { findUnique } } as unknown as PrismaService;
  const guard = new AuthGuard({ verify } as unknown as JwtService, prisma);

  function ctxWithHeaders(headers: Record<string, string | undefined>) {
    const req: { headers: Record<string, string | undefined>; user?: unknown } = { headers };
    const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
    return { ctx, req };
  }

  async function expectUnauthorized(promise: Promise<unknown>, message: string) {
    let error: unknown;
    try {
      await promise;
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getStatus()).toBe(401);
    expect((error as UnauthorizedException).message).toBe(message);
  }

  beforeEach(() => {
    verify.mockReset();
    findUnique.mockReset();
    findUnique.mockResolvedValue({ tokenVersion: 0, role: 'ADMIN' });
  });

  it('rejects a request without an Authorization header with 401 before touching the token', async () => {
    const { ctx } = ctxWithHeaders({});
    await expectUnauthorized(guard.canActivate(ctx), 'Missing token');
    expect(verify).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects a non-Bearer Authorization scheme with 401', async () => {
    const { ctx } = ctxWithHeaders({ authorization: 'Basic dXNlcjpwYXNz' });
    await expectUnauthorized(guard.canActivate(ctx), 'Missing token');
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects a "Bearer" header with no token with 401', async () => {
    // 'Bearer' alone does not match the required 'Bearer ' prefix, so the
    // guard classifies it as a missing token rather than an invalid one.
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer' });
    await expectUnauthorized(guard.canActivate(ctx), 'Missing token');
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects a garbage bearer token with 401 when verification fails', async () => {
    verify.mockImplementation(() => {
      throw new Error('invalid token');
    });
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer not-a-real-jwt' });
    await expectUnauthorized(guard.canActivate(ctx), 'Invalid token');
    expect(verify).toHaveBeenCalledWith('not-a-real-jwt');
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('rejects an expired bearer token with 401', async () => {
    // Shape of the TokenExpiredError thrown by jsonwebtoken for expired JWTs;
    // the package is a transitive dependency and not directly importable here.
    const expired = new Error('jwt expired');
    expired.name = 'TokenExpiredError';
    verify.mockImplementation(() => {
      throw expired;
    });
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer expired.jwt.token' });
    await expectUnauthorized(guard.canActivate(ctx), 'Invalid token');
  });

  it('attaches the verified payload with the current DB role and activates for a valid token', async () => {
    const payload = { sub: 'user-1', email: 'ann@example.com', role: 'ADMIN', tv: 0 };
    verify.mockReturnValue(payload);
    findUnique.mockResolvedValue({ tokenVersion: 0, role: 'ADMIN' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer valid.jwt.token' });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(verify).toHaveBeenCalledWith('valid.jwt.token');
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { tokenVersion: true, role: true },
    });
    expect(req.user).toEqual(payload);
  });

  it('uses the live DB role instead of the role frozen in the token', async () => {
    verify.mockReturnValue({ sub: 'user-1', email: 'ann@example.com', role: 'ADMIN', tv: 2 });
    findUnique.mockResolvedValue({ tokenVersion: 2, role: 'CUSTOMER' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer valid.jwt.token' });

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.user).toEqual({ sub: 'user-1', email: 'ann@example.com', role: 'CUSTOMER', tv: 2 });
  });

  it('rejects a token whose tokenVersion is stale (logout or password reset)', async () => {
    verify.mockReturnValue({ sub: 'user-1', email: 'ann@example.com', role: 'ADMIN', tv: 0 });
    findUnique.mockResolvedValue({ tokenVersion: 1, role: 'ADMIN' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer revoked.jwt.token' });

    await expectUnauthorized(guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('rejects a token whose user no longer exists', async () => {
    verify.mockReturnValue({ sub: 'deleted-user', email: 'gone@example.com', role: 'CUSTOMER', tv: 0 });
    findUnique.mockResolvedValue(null);
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer valid.jwt.token' });

    await expectUnauthorized(guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('fails closed with 401 when the database lookup throws', async () => {
    verify.mockReturnValue({ sub: 'user-1', email: 'ann@example.com', role: 'CUSTOMER', tv: 0 });
    findUnique.mockRejectedValue(new Error('db down'));
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer valid.jwt.token' });

    await expectUnauthorized(guard.canActivate(ctx), 'Invalid token');
  });

  // Payload-shape hardening (F-32): signature/expiry verification is not
  // enough - a validly signed token whose payload lacks a truthy string
  // `sub`/`role` or an integer `tv` must be rejected with the same 401 as any
  // other invalid token, and must never be attached to the request.
  it.each([
    ['empty object', {}],
    ['non-string sub', { sub: 123, role: 'ADMIN', tv: 0 }],
    ['empty sub', { sub: '', role: 'ADMIN', tv: 0 }],
    ['missing role', { sub: 'user-1', tv: 0 }],
    ['empty role', { sub: 'user-1', role: '', tv: 0 }],
    ['non-string role', { sub: 'user-1', role: 42, tv: 0 }],
    ['missing tv', { sub: 'user-1', role: 'ADMIN' }],
    ['non-string tv', { sub: 'user-1', role: 'ADMIN', tv: '0' }],
    ['fractional tv', { sub: 'user-1', role: 'ADMIN', tv: 1.5 }],
    ['negative tv', { sub: 'user-1', role: 'ADMIN', tv: -1 }],
  ])('rejects a verified token whose payload is %s with 401', async (_label, payload) => {
    verify.mockReturnValue(payload);
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    await expectUnauthorized(guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
    expect(findUnique).not.toHaveBeenCalled();
  });
});
