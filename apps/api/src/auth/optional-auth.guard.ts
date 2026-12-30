import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Best-effort authentication for public endpoints that can optionally link a
 * signed-in account (e.g. join waitlist). A missing, expired, revoked or
 * malformed token never blocks the public request; it simply reaches the
 * handler as a guest (`req.user` stays undefined). A valid token is checked
 * exactly like AuthGuard (shape, tokenVersion, fresh role/email from DB).
 */
@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers?.['authorization'];
    if (!h?.startsWith('Bearer ')) return true;
    try {
      const payload = this.jwt.verify(h.slice(7));
      if (
        !payload ||
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        typeof payload.role !== 'string' ||
        !payload.role ||
        !Number.isInteger(payload.tv) ||
        payload.tv < 0
      ) {
        return true;
      }
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { tokenVersion: true, role: true, email: true },
      });
      if (!user || user.tokenVersion !== payload.tv) return true;
      req.user = { ...payload, role: user.role, email: user.email };
    } catch {
      // Invalid token -> public guest request, never a 401 on the public route.
    }
    return true;
  }
}
