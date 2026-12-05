import { BadRequestException } from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { OrdersService } from './orders.service';

function makeServiceWithDeps(prisma: Record<string, any>) {
  const notifications = { publish: jest.fn().mockResolvedValue(undefined), notify: jest.fn().mockResolvedValue({}) };
  const inventory = { reserveForOrder: jest.fn().mockResolvedValue({}) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const marketing = {
    validateCoupon: jest.fn(),
    recordRedemption: jest.fn().mockResolvedValue(undefined),
    recordConversion: jest.fn().mockResolvedValue(undefined),
  };
  const settlement = { reverseForOrder: jest.fn().mockResolvedValue(undefined) };
  const referrals = {
    createForOrder: jest.fn().mockResolvedValue({ id: 'ref-1' }),
    cancelForOrder: jest.fn().mockResolvedValue({ cancelled: false }),
  };
  const service = new OrdersService(
    prisma as unknown as PrismaService,
    notifications as never,
    inventory as never,
    audit as never,
    marketing as never,
    settlement as never,
    referrals as never,
  );
  return { service, notifications, inventory, audit, marketing, settlement, referrals };
}

function makeService(prisma: Record<string, any>) {
  return makeServiceWithDeps(prisma).service;
}

const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' });

describe('OrdersService', () => {
  describe('list', () => {
    it('scopes to the owner and caps the result set', async () => {
      const findMany = jest.fn().mockResolvedValue([]);
      const service = makeService({ order: { findMany } });
      await service.list('u1');
      expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { userId: 'u1' },
        include: expect.objectContaining({ quote: true }),
        take: 100,
      }));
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

  describe('create insurance-priced quote flow', () => {
    it('carries the exact server quote total into amount/deposit while the insurance line remains on the referenced snapshot', async () => {
      const insuranceLine = { id: 'ins-1', name: 'Bảo hiểm thân xe cơ bản', category: 'INSURANCE', priceVnd: '12750000' };
      const quote = {
        id: 'q-insurance',
        userId: 'u1',
        expiresAt: new Date(Date.now() + 60_000),
        // Same exact total as the pricing regression: 850M base + 8M paint +
        // 15M accessory + 12.75M insurance + 23M fees.
        totalVnd: 908_750_000n,
        config: { trimId: 'trim-1', optionIds: ['opt-1', 'ins-1'] },
        snapshot: {
          configuration: { trimId: 'trim-1', optionIds: ['opt-1', 'ins-1'] },
          breakdown: { options: [insuranceLine], optionsTotalVnd: '27750000', onRoadTotalVnd: '908750000' },
        },
      };
      const orderCreate = jest.fn().mockResolvedValue({ id: 'ord-insurance', payments: [] });
      const tx = {
        quote: { findUnique: jest.fn().mockResolvedValue(quote) },
        dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', status: 'ACTIVE' }) },
        order: { create: orderCreate },
        vehicleTrim: { findUnique: jest.fn().mockResolvedValue(null) },
      };
      const prisma = {
        order: { findUnique: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => cb(tx)),
      };
      const service = makeService(prisma);

      await service.create('u1', { quoteId: 'q-insurance', dealerId: 'd1', idempotencyKey: 'key-insurance-1' });

      const orderData = orderCreate.mock.calls[0][0].data;
      // Orders never re-price or round the quote: the BigInt amount is exactly
      // the snapshot total, and the 10% deposit is integer arithmetic on that amount.
      expect(typeof orderData.amountVnd).toBe('bigint');
      expect(orderData.amountVnd).toBe(908_750_000n);
      expect(orderData.depositVnd).toBe(90_875_000n);
      expect(orderData.payments.create.amountVnd).toBe(90_875_000n);
      expect(quote.snapshot.breakdown.options).toEqual([insuranceLine]);
      expect(quote.snapshot.breakdown.optionsTotalVnd).toBe('27750000');
    });
  });

  describe('create referral hook', () => {
    it('persists the canonical referral code and creates the PENDING referral inside the order transaction', async () => {
      const tx = {
        quote: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'q1',
            userId: 'u1',
            expiresAt: new Date(Date.now() + 60_000),
            totalVnd: 1_000_000n,
            config: null,
          }),
        },
        dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', status: 'ACTIVE' }) },
        order: { create: jest.fn().mockResolvedValue({ id: 'ord-1', payments: [] }) },
      };
      const prisma = {
        order: { findUnique: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => cb(tx)),
      };
      const { service, referrals } = makeServiceWithDeps(prisma);

      await service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-referral-1', referralCode: 'lv-abc123' });

      expect(tx.order.create).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ referralCode: 'LV-ABC123' }),
      }));
      expect(referrals.createForOrder).toHaveBeenCalledWith(tx, { code: 'LV-ABC123', orderId: 'ord-1', refereeUserId: 'u1' });
    });

    it('does not revalidate or duplicate the referral on an exact idempotent replay', async () => {
      const existing = { id: 'ord-1', userId: 'u1' };
      const prisma = { order: { findUnique: jest.fn().mockResolvedValue(existing) }, $transaction: jest.fn() };
      const { service, referrals } = makeServiceWithDeps(prisma);

      await expect(service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-1', referralCode: 'LV-ABC123' })).resolves.toBe(existing);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(referrals.createForOrder).not.toHaveBeenCalled();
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
      const { service, notifications, referrals } = makeServiceWithDeps(prisma);
      await service.cancel('u1', 'CUSTOMER', 'ord-1');
      // A cancelled order must not burn coupon usage limits, keep a
      // CONVERTED event inflating campaign attribution, or leave a payable referral.
      expect(tx.couponRedemption.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1' } });
      expect(tx.marketingEvent.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1', type: 'CONVERTED' } });
      expect(referrals.cancelForOrder).toHaveBeenCalledWith(tx, 'ord-1', undefined, 'u1');
      expect(notifications.notify).toHaveBeenCalledWith('u1', 'ORDER_CANCELLED', 'Đơn hàng đã hủy', 'Đơn hàng ord-1 đã được hủy.', '/me?tab=orders', tx);
    });
  });

  describe('cancel dealer scope', () => {
    function makeCancelTx(order: unknown, managerRecord: unknown) {
      return {
        user: { findUnique: jest.fn().mockResolvedValue(managerRecord) },
        order: {
          findUnique: jest.fn().mockResolvedValue(order),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({ id: 'ord-1', status: 'CANCELLED', payments: [], refunds: [] }),
        },
        refund: { findFirst: jest.fn(), create: jest.fn() },
        inventoryReservation: { findUnique: jest.fn().mockResolvedValue(null) },
        couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };
    }

    function makeCancelService(tx: unknown) {
      const prisma = { $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => cb(tx)) };
      return makeService(prisma);
    }

    it('rejects a DEALER_MANAGER cancelling another dealer\'s order before any write', async () => {
      const order = { id: 'ord-1', userId: 'u-buyer', dealerId: 'd-other', status: 'PENDING_DEPOSIT', payments: [] };
      const tx = makeCancelTx(order, { dealerId: 'd-own' });
      const service = makeCancelService(tx);
      await expect(service.cancel('u-manager', 'DEALER_MANAGER', 'ord-1')).rejects.toThrow('Order belongs to another dealer');
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('fails closed for an unbound DEALER_MANAGER', async () => {
      const order = { id: 'ord-1', userId: 'u-buyer', dealerId: 'd-any', status: 'PENDING_DEPOSIT', payments: [] };
      const tx = makeCancelTx(order, { dealerId: null });
      const service = makeCancelService(tx);
      await expect(service.cancel('u-manager', 'DEALER_MANAGER', 'ord-1')).rejects.toThrow('Order belongs to another dealer');
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    });

    it('lets a DEALER_MANAGER cancel their own dealer\'s order', async () => {
      const order = { id: 'ord-1', userId: 'u-buyer', dealerId: 'd-own', status: 'PENDING_DEPOSIT', payments: [] };
      const tx = makeCancelTx(order, { dealerId: 'd-own' });
      const service = makeCancelService(tx);
      await service.cancel('u-manager', 'DEALER_MANAGER', 'ord-1');
      expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
    });

    it('never loads the user record when ADMIN cancels (platform-wide)', async () => {
      const order = { id: 'ord-1', userId: 'u-buyer', dealerId: 'd-any', status: 'PENDING_DEPOSIT', payments: [] };
      const tx = makeCancelTx(order, null);
      const service = makeCancelService(tx);
      await service.cancel('u-admin', 'ADMIN', 'ord-1');
      expect(tx.user.findUnique).not.toHaveBeenCalled();
      expect(tx.order.updateMany).toHaveBeenCalled();
    });

    it('never dealer-scopes a manager cancelling their own purchase', async () => {
      const order = { id: 'ord-1', userId: 'u-manager', dealerId: 'd-other', status: 'PENDING_DEPOSIT', payments: [] };
      const tx = makeCancelTx(order, { dealerId: 'd-own' });
      const service = makeCancelService(tx);
      await service.cancel('u-manager', 'DEALER_MANAGER', 'ord-1');
      expect(tx.user.findUnique).not.toHaveBeenCalled();
      expect(tx.order.updateMany).toHaveBeenCalled();
    });
  });
});
