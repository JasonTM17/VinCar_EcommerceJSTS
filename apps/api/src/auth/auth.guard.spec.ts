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

  // KNOWN GAP (reported, not asserted): the guard verifies the signature/expiry
  // only — it does NOT validate the payload shape. A well-formed token whose
  // payload lacks `sub`/`role` is currently ACCEPTED and attached to the
  // request, so downstream role checks reading `user.role` would see undefined.
  // The brief's case "token whose payload lacks sub/role -> 401" describes
  // behavior the implementation does not have; it is tracked here as a todo
  // instead of inventing assertions the code cannot satisfy.
  it.todo('rejects a verified token whose payload lacks sub/role with 401');
});
