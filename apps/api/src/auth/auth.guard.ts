import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers['authorization'];
    if (!h?.startsWith('Bearer ')) throw new UnauthorizedException('Missing token');
    try {
      const payload = this.jwt.verify(h.slice(7));
      // Fail closed on shape (F-32): a validly signed token without a truthy
      // string `sub`/`role` must never reach handlers as `req.user`.
      if (!payload || typeof payload.sub !== 'string' || !payload.sub || typeof payload.role !== 'string' || !payload.role) {
        throw new UnauthorizedException('Invalid token');
      }
      req.user = payload;
      return true;
    } catch {
      throw new UnauthorizedException('Invalid token');
    }
  }
}
