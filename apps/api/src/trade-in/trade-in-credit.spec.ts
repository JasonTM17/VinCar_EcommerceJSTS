import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { consumeTradeInCreditForOrder, releaseTradeInCreditForOrder, validateTradeInCreditForOrder } from './trade-in-credit';
import { TRADE_IN_ERRORS } from './trade-in.constants';

function makeTx(row: Record<string, unknown> | null) {
  const tx = {
    tradeInRequest: {
      findUnique: jest.fn().mockResolvedValue(row),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  return tx;
}

const accepted = {
  id: 'trade-1',
  userId: 'u1',
  status: 'ACCEPTED',
  offerVnd: 150_000_000n,
  appliedOrderId: null,
};

const input = { tradeInRequestId: 'trade-1', userId: 'u1', payableBeforeCreditVnd: 500_000_000n };

describe('trade-in checkout credit validation', () => {
  it('accepts an owned ACCEPTED positive unconsumed offer without rounding large money', async () => {
    const exact = 9_007_199_254_740_993n;
    const tx = makeTx({ ...accepted, offerVnd: exact });
    await expect(
      validateTradeInCreditForOrder(tx as never, { ...input, payableBeforeCreditVnd: exact }),
    ).resolves.toEqual(expect.objectContaining({ id: 'trade-1', offerVnd: exact }));
  });

  it('rejects a missing request as 404 and a foreign request as forbidden before mutation', async () => {
    await expect(validateTradeInCreditForOrder(makeTx(null) as never, input)).rejects.toThrow(NotFoundException);
    await expect(validateTradeInCreditForOrder(makeTx({ ...accepted, userId: 'other' }) as never, input)).rejects.toThrow(ForbiddenException);
    await expect(validateTradeInCreditForOrder(makeTx({ ...accepted, userId: 'other' }) as never, input)).rejects.toThrow(TRADE_IN_ERRORS.forbidden);
  });

  it.each(['SUBMITTED', 'REVIEWING', 'OFFERED', 'REJECTED', 'CANCELLED'])('rejects non-ACCEPTED status %s', async (status) => {
    await expect(validateTradeInCreditForOrder(makeTx({ ...accepted, status }) as never, input)).rejects.toThrow(ConflictException);
    await expect(validateTradeInCreditForOrder(makeTx({ ...accepted, status }) as never, input)).rejects.toThrow(TRADE_IN_ERRORS.creditUnavailable);
  });

  it.each([null, 0n, -1n])('fails closed for stored non-positive offer %s', async (offerVnd) => {
    await expect(validateTradeInCreditForOrder(makeTx({ ...accepted, offerVnd }) as never, input)).rejects.toThrow(TRADE_IN_ERRORS.creditUnavailable);
  });

  it('rejects an already consumed credit as unavailable', async () => {
    await expect(
      validateTradeInCreditForOrder(makeTx({ ...accepted, appliedOrderId: 'ord-existing' }) as never, input),
    ).rejects.toThrow(TRADE_IN_ERRORS.creditUnavailable);
  });

  it('rejects a credit one VND above the post-coupon total and accepts exact equality', async () => {
    await expect(
      validateTradeInCreditForOrder(makeTx(accepted) as never, { ...input, payableBeforeCreditVnd: 149_999_999n }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      validateTradeInCreditForOrder(makeTx(accepted) as never, { ...input, payableBeforeCreditVnd: 149_999_999n }),
    ).rejects.toThrow(TRADE_IN_ERRORS.creditExceedsOrder);
    await expect(
      validateTradeInCreditForOrder(makeTx(accepted) as never, { ...input, payableBeforeCreditVnd: 150_000_000n }),
    ).resolves.toEqual(expect.objectContaining({ offerVnd: 150_000_000n }));
  });
});

describe('trade-in credit consumption and release preconditions', () => {
  it('consumes through one atomic owner+ACCEPTED+unconsumed+exact-offer update', async () => {
    const tx = makeTx(accepted);
    await consumeTradeInCreditForOrder(tx as never, { credit: accepted, orderId: 'ord-1' });
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', userId: 'u1', status: 'ACCEPTED', offerVnd: 150_000_000n, appliedOrderId: null },
      data: { appliedOrderId: 'ord-1', appliedAt: expect.any(Date) },
    });
  });

  it('translates a lost concurrent consumption race into TRADE_IN_CREDIT_UNAVAILABLE', async () => {
    const tx = makeTx(accepted);
    tx.tradeInRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(consumeTradeInCreditForOrder(tx as never, { credit: accepted, orderId: 'ord-1' })).rejects.toThrow(ConflictException);
    await expect(consumeTradeInCreditForOrder(tx as never, { credit: accepted, orderId: 'ord-1' })).rejects.toThrow(TRADE_IN_ERRORS.creditUnavailable);
  });

  it('releases only the marker owned by the cancelled order and is idempotent on replay', async () => {
    const tx = makeTx(accepted);
    await expect(releaseTradeInCreditForOrder(tx as never, { orderId: 'ord-1', tradeInRequestId: 'trade-1' })).resolves.toBe(true);
    expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'trade-1', appliedOrderId: 'ord-1' },
      data: { appliedOrderId: null, appliedAt: null },
    });
    tx.tradeInRequest.updateMany.mockResolvedValue({ count: 0 });
    await expect(releaseTradeInCreditForOrder(tx as never, { orderId: 'ord-1', tradeInRequestId: 'trade-1' })).resolves.toBe(false);
  });

  it('does no write at all for an order without a trade-in reference', async () => {
    const tx = makeTx(accepted);
    await expect(releaseTradeInCreditForOrder(tx as never, { orderId: 'ord-1', tradeInRequestId: null })).resolves.toBe(false);
    expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
  });
});
