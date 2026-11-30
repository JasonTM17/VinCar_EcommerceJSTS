import { BadRequestException } from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { OrdersService } from './orders.service';

function makeService(prisma: Record<string, any>) {
  const notifications = { publish: jest.fn().mockResolvedValue(undefined) } as never;
  const inventory = { reserveForOrder: jest.fn().mockResolvedValue({}) } as never;
  const audit = { record: jest.fn().mockResolvedValue(undefined) } as never;
  const marketing = {
    validateCoupon: jest.fn(),
    recordRedemption: jest.fn().mockResolvedValue(undefined),
    recordConversion: jest.fn().mockResolvedValue(undefined),
  } as never;
  const settlement = { reverseForOrder: jest.fn().mockResolvedValue(undefined) } as never;
  return new OrdersService(prisma as unknown as PrismaService, notifications, inventory, audit, marketing, settlement);
}

const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' });

describe('OrdersService', () => {
  describe('list', () => {
    it('scopes to the owner and caps the result set', async () => {
      const findMany = jest.fn().mockResolvedValue([]);
      const service = makeService({ order: { findMany } });
      await service.list('u1');
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u1' }, take: 100 }));
    });
  });

  describe('create idempotency race', () => {
    it('returns the existing order when a concurrent duplicate hits the unique key', async () => {
      const existing = { id: 'ord-1', userId: 'u1', payments: [] };
      const findUnique = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(existing);
      const prisma = {
        order: { findUnique },
        $transaction: jest.fn().mockRejectedValue(p2002),
      };
      const service = makeService(prisma);
      const result = await service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-1' });
      expect(result).toBe(existing);
      expect(findUnique).toHaveBeenLastCalledWith({ where: { idempotencyKey: 'key-1' }, include: { payments: true } });
    });

    it('answers a cross-user key conflict with a 400, never a 500', async () => {
      const findUnique = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'ord-9', userId: 'someone-else' });
      const prisma = { order: { findUnique }, $transaction: jest.fn().mockRejectedValue(p2002) };
      const service = makeService(prisma);
      // Same conflict semantics as the pre-check path: a P2002 race for
      // another user's key must not surface as an unhandled 500.
      await expect(service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-1' })).rejects.toThrow('Idempotency key conflict');
    });

    it('returns the stored order on an exact idempotent replay', async () => {
      const existing = { id: 'ord-1', userId: 'u1' };
      const findUnique = jest.fn().mockResolvedValue(existing);
      const $transaction = jest.fn();
      const service = makeService({ order: { findUnique }, $transaction });
      const result = await service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-1' });
      expect(result).toBe(existing);
      expect($transaction).not.toHaveBeenCalled();
    });
  });

  describe('cancel race guard', () => {
    it('refuses a second concurrent cancel before any refund is created', async () => {
      const tx = {
        order: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', payments: [] }),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          update: jest.fn(),
        },
        refund: { findFirst: jest.fn(), create: jest.fn() },
        inventoryReservation: { findUnique: jest.fn().mockResolvedValue(null) },
        couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };
      const prisma = { $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(tx)) };
      const service = makeService(prisma);
      await expect(service.cancel('u1', 'CUSTOMER', 'ord-1')).rejects.toThrow(BadRequestException);
      expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
      expect(tx.refund.create).not.toHaveBeenCalled();
    });

    it('blocks non-owners and non-admin roles', async () => {
      const tx = { order: { findUnique: jest.fn().mockResolvedValue({ id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', payments: [] }) } };
      const prisma = { $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(tx)) };
      const service = makeService(prisma);
      await expect(service.cancel('intruder', 'CUSTOMER', 'ord-1')).rejects.toThrow('Not your order');
    });

    it('releases the coupon slot and the campaign conversion on cancel', async () => {
      const tx = {
        order: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ord-1', userId: 'u1', status: 'DEPOSIT_PAID', payments: [] }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({ id: 'ord-1', status: 'CANCELLED', payments: [], refunds: [] }),
        },
        refund: { findFirst: jest.fn(), create: jest.fn() },
        inventoryReservation: { findUnique: jest.fn().mockResolvedValue(null) },
        couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
        marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      };
      const prisma = { $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(tx)) };
      const service = makeService(prisma);
      await service.cancel('u1', 'CUSTOMER', 'ord-1');
      // A cancelled order must not burn coupon usage limits or keep a
      // CONVERTED event inflating campaign attribution.
      expect(tx.couponRedemption.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1' } });
      expect(tx.marketingEvent.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1', type: 'CONVERTED' } });
    });
  });
});
