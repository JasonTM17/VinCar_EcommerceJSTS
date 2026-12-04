import { ExecutionContext, UnauthorizedException } from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';

import { AuthGuard } from './auth.guard';

describe('AuthGuard', () => {
  const verify = jest.fn();
  const guard = new AuthGuard({ verify } as unknown as JwtService);

  function ctxWithHeaders(headers: Record<string, string | undefined>) {
    const req: { headers: Record<string, string | undefined>; user?: unknown } = { headers };
    const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
    return { ctx, req };
  }

  function expectUnauthorized(fn: () => unknown, message: string) {
    let error: unknown;
    try {
      fn();
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getStatus()).toBe(401);
    expect((error as UnauthorizedException).message).toBe(message);
  }

  beforeEach(() => {
    verify.mockReset();
  });

  it('rejects a request without an Authorization header with 401 before touching the token', () => {
    const { ctx } = ctxWithHeaders({});
    expectUnauthorized(() => guard.canActivate(ctx), 'Missing token');
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects a non-Bearer Authorization scheme with 401', () => {
    const { ctx } = ctxWithHeaders({ authorization: 'Basic dXNlcjpwYXNz' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Missing token');
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects a "Bearer" header with no token with 401', () => {
    // 'Bearer' alone does not match the required 'Bearer ' prefix, so the
    // guard classifies it as a missing token rather than an invalid one.
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Missing token');
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects a garbage bearer token with 401 when verification fails', () => {
    verify.mockImplementation(() => {
      throw new Error('invalid token');
    });
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer not-a-real-jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(verify).toHaveBeenCalledWith('not-a-real-jwt');
  });

  it('rejects an expired bearer token with 401', () => {
    // Shape of the TokenExpiredError thrown by jsonwebtoken for expired JWTs;
    // the package is a transitive dependency and not directly importable here.
    const expired = new Error('jwt expired');
    expired.name = 'TokenExpiredError';
    verify.mockImplementation(() => {
      throw expired;
    });
    const { ctx } = ctxWithHeaders({ authorization: 'Bearer expired.jwt.token' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
  });

  it('attaches the verified payload to the request and activates for a valid token', () => {
    const payload = { sub: 'user-1', email: 'ann@example.com', role: 'ADMIN' };
    verify.mockReturnValue(payload);
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer valid.jwt.token' });

    expect(guard.canActivate(ctx)).toBe(true);
    expect(verify).toHaveBeenCalledWith('valid.jwt.token');
    expect(req.user).toEqual(payload);
  });

  // Payload-shape hardening (F-32): signature/expiry verification is not
  // enough — a validly signed token whose payload lacks a truthy string
  // `sub`/`role` must be rejected with the same 401 as any other invalid
  // token, and must never be attached to the request.
  it('rejects a verified token whose payload is an empty object with 401', () => {
    verify.mockReturnValue({});
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('rejects a verified token whose sub is not a string with 401', () => {
    verify.mockReturnValue({ sub: 123, role: 'ADMIN' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('rejects a verified token whose sub is an empty string with 401', () => {
    verify.mockReturnValue({ sub: '', role: 'ADMIN' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('rejects a verified token whose role is missing with 401', () => {
    verify.mockReturnValue({ sub: 'user-1' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('rejects a verified token whose role is an empty string with 401', () => {
    verify.mockReturnValue({ sub: 'user-1', role: '' });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });

  it('rejects a verified token whose role is not a string with 401', () => {
    verify.mockReturnValue({ sub: 'user-1', role: 42 });
    const { ctx, req } = ctxWithHeaders({ authorization: 'Bearer validly-signed.jwt' });
    expectUnauthorized(() => guard.canActivate(ctx), 'Invalid token');
    expect(req.user).toBeUndefined();
  });
});
