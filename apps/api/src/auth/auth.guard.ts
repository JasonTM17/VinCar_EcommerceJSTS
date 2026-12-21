import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers['authorization'];
    if (!h?.startsWith('Bearer ')) throw new UnauthorizedException('Missing token');
    try {
      const payload = this.jwt.verify(h.slice(7));
      // Fail closed on shape (F-32): a validly signed token without a truthy
      // string `sub`/`role` and a non-negative integer token version `tv` must
      // never reach handlers as `req.user`.
      if (
        !payload ||
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        typeof payload.role !== 'string' ||
        !payload.role ||
        !Number.isInteger(payload.tv) ||
        payload.tv < 0
      ) {
        throw new UnauthorizedException('Invalid token');
      }
      // Server-side revocation and role freshness: the account must still
      // exist, its tokenVersion must match the token's `tv`, and authorization
      // always uses the current DB role rather than the role frozen in the JWT.
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { tokenVersion: true, role: true },
      });
      if (!user || user.tokenVersion !== payload.tv) {
        throw new UnauthorizedException('Invalid token');
      }
      req.user = { ...payload, role: user.role };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid token');
    }
  }
}
