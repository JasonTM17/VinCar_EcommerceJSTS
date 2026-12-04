import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

export type DealerScopeUser = { sub: string; role: string };

/**
 * Resolves which dealer a seller-side caller may act on. The JWT never carries
 * a dealerId, so the binding is always loaded from the user record server-side:
 * a SELLER is pinned to their bound dealer (any dealerId query is ignored) and
 * a DEALER_MANAGER is likewise pinned — an absent query defaults to their own
 * dealer, a foreign one fails closed. ADMIN stays platform-wide and must name
 * the dealer explicitly. An unbound seller/manager can never resolve a scope,
 * so every read fails closed instead of leaking another dealer's rows.
 */
export async function resolveDealerId(prisma: Pick<PrismaService, 'user'>, user: DealerScopeUser, dealerIdQuery?: string): Promise<string> {
  if (user.role === 'SELLER') {
    const record = await prisma.user.findUnique({ where: { id: user.sub }, select: { dealerId: true } });
    if (!record?.dealerId) throw new ForbiddenException('Seller has no dealer bound');
    return record.dealerId;
  }
  if (user.role === 'DEALER_MANAGER') {
    const record = await prisma.user.findUnique({ where: { id: user.sub }, select: { dealerId: true } });
    if (!record?.dealerId) throw new ForbiddenException('Dealer scope mismatch');
    if (dealerIdQuery && dealerIdQuery !== record.dealerId) throw new ForbiddenException('Dealer scope mismatch');
    return record.dealerId;
  }
  if (user.role === 'ADMIN') {
    if (!dealerIdQuery) throw new BadRequestException('dealerId required');
    return dealerIdQuery;
  }
  throw new ForbiddenException('Sellers only');
}
