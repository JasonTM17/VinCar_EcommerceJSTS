import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TRADE_IN_ERRORS } from './trade-in.constants';

export interface ValidatedTradeInCredit {
  id: string;
  userId: string;
  status: string;
  offerVnd: bigint;
  appliedOrderId: string | null;
}

/**
 * Validates the customer-selected credit immediately inside the order
 * transaction. `payableBeforeCreditVnd` is deliberately the post-coupon order
 * total: subtracting a larger credit there would create a negative payable
 * amount, so the honest policy is rejection rather than a silent cap.
 */
export async function validateTradeInCreditForOrder(
  tx: Prisma.TransactionClient,
  input: { tradeInRequestId: string; userId: string; payableBeforeCreditVnd: bigint },
): Promise<ValidatedTradeInCredit> {
  const request = await tx.tradeInRequest.findUnique({
    where: { id: input.tradeInRequestId },
    select: { id: true, userId: true, status: true, offerVnd: true, appliedOrderId: true },
  });
  if (!request) throw new NotFoundException(TRADE_IN_ERRORS.notFound);
  if (request.userId !== input.userId) throw new ForbiddenException(TRADE_IN_ERRORS.forbidden);

  const offerVnd = request.offerVnd;
  if (request.status !== 'ACCEPTED' || offerVnd === null || offerVnd <= 0n || request.appliedOrderId) {
    throw new ConflictException(TRADE_IN_ERRORS.creditUnavailable);
  }
  if (offerVnd > input.payableBeforeCreditVnd) throw new BadRequestException(TRADE_IN_ERRORS.creditExceedsOrder);

  return { ...request, offerVnd };
}

/**
 * Claims the credit with the same ownership/status/unconsumed preconditions in
 * the UPDATE itself. A concurrent checkout can create its own tentative order
 * row, but only one transaction can turn this UPDATE non-zero; the loser throws
 * and PostgreSQL rolls its order back with the transaction.
 */
export async function consumeTradeInCreditForOrder(
  tx: Prisma.TransactionClient,
  input: { credit: ValidatedTradeInCredit; orderId: string; appliedAt?: Date },
): Promise<void> {
  const claimed = await tx.tradeInRequest.updateMany({
    where: {
      id: input.credit.id,
      userId: input.credit.userId,
      status: 'ACCEPTED',
      offerVnd: input.credit.offerVnd,
      appliedOrderId: null,
    },
    data: { appliedOrderId: input.orderId, appliedAt: input.appliedAt ?? new Date() },
  });
  if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.creditUnavailable);
}

/**
 * Releases only the consumption marker owned by this order. The cancelled
 * order keeps tradeInRequestId/tradeInCreditVnd as historical evidence; this
 * pair is what makes the accepted credit selectable again. A zero-count update
 * is an idempotent no-op, never a reason to resurrect or duplicate credit.
 */
export async function releaseTradeInCreditForOrder(
  tx: Prisma.TransactionClient,
  input: { orderId: string; tradeInRequestId: string | null | undefined },
): Promise<boolean> {
  if (!input.tradeInRequestId) return false;
  const released = await tx.tradeInRequest.updateMany({
    where: { id: input.tradeInRequestId, appliedOrderId: input.orderId },
    data: { appliedOrderId: null, appliedAt: null },
  });
  return released.count > 0;
}
