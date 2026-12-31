import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { validate } from 'class-validator';

import { OrderLifecycleController } from './order-lifecycle.controller';
import { OrderDto, OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { ORDER_DETAIL_INCLUDE } from '../selling/order-detail';

function makeServiceWithDeps(prisma: Record<string, any>) {
  const notifications = { publish: jest.fn().mockResolvedValue(undefined), publishEmail: jest.fn().mockResolvedValue(undefined), notify: jest.fn().mockResolvedValue({}) };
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

      await service.create('u1', { quoteId: 'q-insurance', dealerId: 'd1', idempotencyKey: 'idem-insurance-1' });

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
      const prisma = {
        $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => {
          (tx as Record<string, unknown>).$queryRaw = jest.fn().mockResolvedValue([]);
          return cb(tx);
        }),
      };
      const service = makeService(prisma);
      await expect(service.cancel('u1', 'CUSTOMER', 'ord-1')).rejects.toThrow(BadRequestException);
      expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'CANCELLED' } });
      expect(tx.refund.create).not.toHaveBeenCalled();
    });

    it('blocks non-owners and non-admin roles', async () => {
      const tx = { order: { findUnique: jest.fn().mockResolvedValue({ id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', payments: [] }) } };
      const prisma = {
        $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => {
          (tx as Record<string, unknown>).$queryRaw = jest.fn().mockResolvedValue([]);
          return cb(tx);
        }),
      };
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
      const prisma = {
        $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => {
          (tx as Record<string, unknown>).$queryRaw = jest.fn().mockResolvedValue([]);
          return cb(tx);
        }),
      };
      const { service, notifications, referrals } = makeServiceWithDeps(prisma);
      await service.cancel('u1', 'CUSTOMER', 'ord-1');
      // A cancelled order must not burn coupon usage limits, keep a
      // CONVERTED event inflating campaign attribution, or leave a payable referral.
      expect(tx.couponRedemption.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1' } });
      expect(tx.marketingEvent.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-1', type: 'CONVERTED' } });
      expect(referrals.cancelForOrder).toHaveBeenCalledWith(tx, 'ord-1', undefined, 'u1');
      expect(notifications.notify).toHaveBeenCalledWith('u1', 'ORDER_CANCELLED', 'Đơn hàng đã hủy', 'Đơn hàng ord-1 đã được hủy.', '/me?tab=orders', tx);
      expect(notifications.publishEmail).toHaveBeenCalledWith(tx, 'ORDER_CANCELLED', { userId: 'u1', orderId: 'ord-1' });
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
      const prisma = {
        $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => {
          (tx as Record<string, unknown>).$queryRaw = jest.fn().mockResolvedValue([]);
          return cb(tx);
        }),
      };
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

  describe('deliver dealer-scoped staff transition', () => {
    const seller = { sub: 'seller-1', role: 'SELLER' };
    const admin = { sub: 'admin-1', role: 'ADMIN' };
    const customer = { sub: 'customer-1', role: 'CUSTOMER' };
    const allocatedOrder = { id: 'ord-1', userId: 'buyer-1', dealerId: 'dealer-1', status: 'ALLOCATED' };

    type DeliveryOrder = {
      id: string;
      userId: string;
      dealerId: string;
      status: string;
      quote?: { config?: unknown; snapshot?: unknown } | null;
    };

    const reviewBody =
      'Cảm ơn bạn đã nhận xe. Hãy chia sẻ trải nghiệm của bạn để giúp khách hàng khác chọn xe phù hợp.';

    function arrangeDelivery(options: {
      order?: DeliveryOrder | null;
      claimCount?: number;
      userRecord?: unknown;
      unitId?: string | null;
      unitCount?: number;
      model?: unknown;
      trim?: unknown;
      review?: unknown;
    } = {}) {
      const order = options.order === undefined ? allocatedOrder : options.order;
      const unitId = options.unitId === undefined ? 'unit-1' : options.unitId;
      const tx = {
        order: {
          findUnique: jest.fn().mockResolvedValue(order),
          updateMany: jest.fn().mockResolvedValue({ count: options.claimCount ?? 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'ord-1', status: 'DELIVERED' }),
        },
        inventoryReservation: { findUnique: jest.fn().mockResolvedValue(unitId ? { vehicleUnitId: unitId } : null) },
        vehicleUnit: { updateMany: jest.fn().mockResolvedValue({ count: options.unitCount ?? 1 }) },
        vehicleModel: { findUnique: jest.fn().mockResolvedValue(options.model ?? null) },
        vehicleTrim: { findUnique: jest.fn().mockResolvedValue(options.trim ?? null) },
        vehicleReview: { findUnique: jest.fn().mockResolvedValue(options.review ?? null) },
      };
      const prisma = {
        user: { findUnique: jest.fn().mockResolvedValue(options.userRecord === undefined ? { dealerId: 'dealer-1' } : options.userRecord) },
        $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => cb(tx)),
      };
      const deps = makeServiceWithDeps(prisma);
      return { ...deps, prisma, tx };
    }

    it('claims ALLOCATED -> DELIVERED atomically and writes audit plus customer notification in that transaction', async () => {
      const { service, prisma, tx, audit, notifications } = arrangeDelivery();

      const updated = await service.deliver(seller, 'ord-1', 'dealer-query-ignored', '  Khách đã kiểm tra và nhận xe  ');

      // A seller's query string never widens scope: the binding is loaded from
      // their user record and is embedded in the atomic precondition UPDATE.
      expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: seller.sub }, select: { dealerId: true } });
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'ord-1', dealerId: 'dealer-1', status: 'ALLOCATED' },
        data: { status: 'DELIVERED' },
      });
      // The car leaves the active fleet at handover.
      expect(tx.vehicleUnit.updateMany).toHaveBeenCalledWith({
        where: { id: 'unit-1', status: 'ALLOCATED' },
        data: { status: 'SOLD' },
      });
      expect(audit.record).toHaveBeenCalledWith(tx, {
        actorId: seller.sub,
        action: 'ORDER_DELIVERED',
        resource: 'Order',
        resourceId: 'ord-1',
        meta: {
          orderId: 'ord-1',
          dealerId: 'dealer-1',
          from: 'ALLOCATED',
          to: 'DELIVERED',
          vehicleUnitId: 'unit-1',
          note: 'Khách đã kiểm tra và nhận xe',
        },
      });
      expect(notifications.notify).toHaveBeenNthCalledWith(
        1,
        'buyer-1',
        'ORDER_DELIVERED',
        'Đã bàn giao xe',
        'Đơn hàng ord-1 đã được bàn giao thành công.',
        '/me?tab=orders',
        tx,
      );
      // No quote context in this fixture: the review invite still fires, using
      // the generic profile fallback and after ORDER_DELIVERED.
      expect(notifications.notify).toHaveBeenNthCalledWith(
        2,
        'buyer-1',
        'REVIEW_INVITE',
        'Mời bạn đánh giá trải nghiệm nhận xe',
        reviewBody,
        '/me?tab=reviews',
        tx,
      );
      expect(updated).toEqual({ id: 'ord-1', status: 'DELIVERED' });
    });

    it('sends a model-specific review invite from a published snapshot slug after ORDER_DELIVERED', async () => {
      const order: DeliveryOrder = {
        ...allocatedOrder,
        quote: {
          config: { trimId: 'trim-1' },
          snapshot: {
            configuration: { modelSlug: 'lv-5-suv', modelName: 'LV-5 SUV' },
          },
        },
      };
      const model = { id: 'model-1', slug: 'lv-5-suv', name: 'LV-5 SUV', status: 'PUBLISHED' };
      const { service, tx, notifications } = arrangeDelivery({ order, model });

      await service.deliver(seller, 'ord-1');

      expect(tx.order.findUnique).toHaveBeenCalledWith({
        where: { id: 'ord-1' },
        select: {
          id: true,
          userId: true,
          dealerId: true,
          status: true,
          quote: { select: { config: true, snapshot: true } },
        },
      });
      expect(tx.vehicleModel.findUnique).toHaveBeenCalledWith({
        where: { slug: 'lv-5-suv' },
        select: { id: true, slug: true, name: true, status: true },
      });
      expect(tx.vehicleTrim.findUnique).not.toHaveBeenCalled();
      expect(tx.vehicleReview.findUnique).toHaveBeenCalledWith({
        where: { userId_vehicleModelId: { userId: 'buyer-1', vehicleModelId: 'model-1' } },
        select: { id: true },
      });
      expect(notifications.notify.mock.calls[0]).toEqual([
        'buyer-1',
        'ORDER_DELIVERED',
        'Đã bàn giao xe',
        'Đơn hàng ord-1 đã được bàn giao thành công.',
        '/me?tab=orders',
        tx,
      ]);
      expect(notifications.notify).toHaveBeenNthCalledWith(
        2,
        'buyer-1',
        'REVIEW_INVITE',
        'Mời bạn đánh giá LV-5 SUV',
        reviewBody,
        '/vehicles/lv-5-suv#reviews',
        tx,
      );
    });

    it('resolves the model through quote trimId when the snapshot has no slug', async () => {
      const order: DeliveryOrder = {
        ...allocatedOrder,
        quote: {
          config: { trimId: 'trim-1' },
          snapshot: { configuration: { modelName: 'LV-7 SUV' } },
        },
      };
      const trim = {
        id: 'trim-1',
        modelId: 'model-2',
        model: { id: 'model-2', slug: 'lv-7-suv', name: 'LV-7 SUV', status: 'PUBLISHED' },
      };
      const { service, tx, notifications } = arrangeDelivery({ order, trim });

      await service.deliver(seller, 'ord-1');

      expect(tx.vehicleModel.findUnique).not.toHaveBeenCalled();
      expect(tx.vehicleTrim.findUnique).toHaveBeenCalledWith({
        where: { id: 'trim-1' },
        select: {
          id: true,
          modelId: true,
          model: { select: { id: true, slug: true, name: true, status: true } },
        },
      });
      expect(notifications.notify).toHaveBeenNthCalledWith(
        2,
        'buyer-1',
        'REVIEW_INVITE',
        'Mời bạn đánh giá LV-7 SUV',
        reviewBody,
        '/vehicles/lv-7-suv#reviews',
        tx,
      );
    });

    it.each([
      ['unpublished model', {
        order: {
          ...allocatedOrder,
          quote: { config: null, snapshot: { configuration: { modelSlug: 'lv-5-suv' } } },
        },
        model: { id: 'model-1', slug: 'lv-5-suv', name: 'LV-5 SUV', status: 'DRAFT' },
      }],
      ['missing model', {
        order: {
          ...allocatedOrder,
          quote: { config: null, snapshot: { configuration: { modelSlug: 'missing-model' } } },
        },
        model: null,
      }],
      ['no model context', { order: allocatedOrder }],
    ])('falls back to the generic review invite for %s', async (_label, options) => {
      const { service, notifications, tx } = arrangeDelivery(options);

      const updated = await service.deliver(seller, 'ord-1');

      expect(updated).toEqual({ id: 'ord-1', status: 'DELIVERED' });
      expect(notifications.notify).toHaveBeenNthCalledWith(
        1,
        'buyer-1',
        'ORDER_DELIVERED',
        'Đã bàn giao xe',
        'Đơn hàng ord-1 đã được bàn giao thành công.',
        '/me?tab=orders',
        tx,
      );
      expect(notifications.notify).toHaveBeenNthCalledWith(
        2,
        'buyer-1',
        'REVIEW_INVITE',
        'Mời bạn đánh giá trải nghiệm nhận xe',
        reviewBody,
        '/me?tab=reviews',
        tx,
      );
    });

    it('skips the review invite when the customer already reviewed the resolved model', async () => {
      const order: DeliveryOrder = {
        ...allocatedOrder,
        quote: {
          config: null,
          snapshot: { configuration: { modelSlug: 'lv-5-suv', modelName: 'LV-5 SUV' } },
        },
      };
      const model = { id: 'model-1', slug: 'lv-5-suv', name: 'LV-5 SUV', status: 'PUBLISHED' };
      const { service, notifications } = arrangeDelivery({ order, model, review: { id: 'review-1' } });

      await service.deliver(seller, 'ord-1');

      expect(notifications.notify).toHaveBeenCalledTimes(1);
      expect(notifications.notify).toHaveBeenCalledWith(
        'buyer-1',
        'ORDER_DELIVERED',
        'Đã bàn giao xe',
        'Đơn hàng ord-1 đã được bàn giao thành công.',
        '/me?tab=orders',
        notifications.notify.mock.calls[0][5],
      );
      expect(notifications.notify.mock.calls.some((call) => call[1] === 'REVIEW_INVITE')).toBe(false);
    });

    it.each([
      ['null snapshot and config', { config: null, snapshot: null }],
      ['primitive snapshot and config', { config: 42, snapshot: 'legacy' }],
      ['odd configuration value', { config: { trimId: { bad: true } }, snapshot: { configuration: 'nope' } }],
      ['invalid slug and non-string name', {
        config: [],
        snapshot: { configuration: { modelSlug: 'Bad Slug!', modelName: 123, trimId: null } },
      }],
    ])('never fails delivery for a malformed quote (%s) and uses the generic invite', async (_label, quote) => {
      const order: DeliveryOrder = { ...allocatedOrder, quote };
      const { service, tx, notifications } = arrangeDelivery({ order });

      const updated = await service.deliver(seller, 'ord-1');

      expect(updated).toEqual({ id: 'ord-1', status: 'DELIVERED' });
      expect(tx.vehicleModel.findUnique).not.toHaveBeenCalled();
      expect(tx.vehicleTrim.findUnique).not.toHaveBeenCalled();
      expect(tx.vehicleReview.findUnique).not.toHaveBeenCalled();
      expect(notifications.notify).toHaveBeenNthCalledWith(
        2,
        'buyer-1',
        'REVIEW_INVITE',
        'Mời bạn đánh giá trải nghiệm nhận xe',
        reviewBody,
        '/me?tab=reviews',
        tx,
      );
    });

    it('refuses to deliver when the physical unit is no longer ALLOCATED, leaving no audit row', async () => {
      const { service, tx, audit, notifications } = arrangeDelivery({ unitCount: 0 });

      await expect(service.deliver(seller, 'ord-1')).rejects.toThrow('Vehicle unit is no longer ALLOCATED');
      expect(tx.vehicleUnit.updateMany).toHaveBeenCalledWith({
        where: { id: 'unit-1', status: 'ALLOCATED' },
        data: { status: 'SOLD' },
      });
      expect(audit.record).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('delivers a preorder with no linked unit without touching inventory', async () => {
      const { service, tx, audit } = arrangeDelivery({ unitId: null });

      await service.deliver(seller, 'ord-1');

      expect(tx.vehicleUnit.updateMany).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({
        action: 'ORDER_DELIVERED',
        meta: expect.objectContaining({ vehicleUnitId: null }),
      }));
    });

    it('lets ADMIN deliver through the same edge only when the explicit dealer scope matches', async () => {
      const { service, prisma, tx } = arrangeDelivery();

      await service.deliver(admin, 'ord-1', 'dealer-1');

      expect(prisma.user.findUnique).not.toHaveBeenCalled();
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: 'ord-1', dealerId: 'dealer-1', status: 'ALLOCATED' },
        data: { status: 'DELIVERED' },
      });
    });

    it.each(['PENDING_DEPOSIT', 'DEPOSIT_PAID', 'DELIVERED', 'CANCELLED'])('rejects delivery from %s without side effects', async (status) => {
      const { service, tx, audit, notifications } = arrangeDelivery({ order: { ...allocatedOrder, status } });

      await expect(service.deliver(seller, 'ord-1')).rejects.toThrow(BadRequestException);
      await expect(service.deliver(seller, 'ord-1')).rejects.toThrow(`current: ${status}`);
      expect(tx.order.updateMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('forbids an order outside the resolved dealer scope before any write', async () => {
      const { service, tx, audit, notifications } = arrangeDelivery({ order: { ...allocatedOrder, dealerId: 'dealer-other' } });

      await expect(service.deliver(seller, 'ord-1')).rejects.toThrow(ForbiddenException);
      await expect(service.deliver(seller, 'ord-1')).rejects.toThrow('Order belongs to another dealer');
      expect(tx.order.updateMany).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('rejects a concurrent/replayed claim that wins zero rows without duplicate audit or notification', async () => {
      const { service, tx, audit, notifications } = arrangeDelivery({ claimCount: 0 });

      await expect(service.deliver(seller, 'ord-1')).rejects.toThrow('Order state changed; refresh and retry');
      expect(tx.order.updateMany).toHaveBeenCalledTimes(1);
      expect(audit.record).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
      expect(tx.order.findUniqueOrThrow).not.toHaveBeenCalled();
    });

    it('rejects non-staff roles before opening the mutation transaction', async () => {
      const { service, prisma, tx } = arrangeDelivery();

      await expect(service.deliver(customer, 'ord-1', 'dealer-1')).rejects.toThrow(ForbiddenException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.order.findUnique).not.toHaveBeenCalled();
    });

    it('requires ADMIN to name a dealer before opening the mutation transaction', async () => {
      const { service, prisma, tx } = arrangeDelivery();

      await expect(service.deliver(admin, 'ord-1')).rejects.toThrow('dealerId required');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(tx.order.findUnique).not.toHaveBeenCalled();
    });

    it('wires the seller delivery controller action to the scoped service method', async () => {
      const orders = { deliver: jest.fn().mockResolvedValue({ id: 'ord-1', status: 'DELIVERED' }) };
      const controller = new OrderLifecycleController(orders as never);

      await controller.deliver(seller, 'ord-1', { note: 'Đã ký biên bản' }, { dealerId: 'dealer-1' });

      expect(orders.deliver).toHaveBeenCalledWith(seller, 'ord-1', 'dealer-1', 'Đã ký biên bản');
    });
  });

  describe('trade-in credit order DTO boundary', () => {
    function orderDto(extra: Record<string, unknown>) {
      return Object.assign(new OrderDto(), {
        quoteId: 'q1',
        dealerId: 'd1',
        idempotencyKey: 'key-valid-1',
        ...extra,
      });
    }

    it('accepts an omitted or conservative string tradeInRequestId', async () => {
      expect(await validate(orderDto({}))).toHaveLength(0);
      expect(await validate(orderDto({ tradeInRequestId: 'trade-1' }))).toHaveLength(0);
    });

    it('rejects a non-string or oversized tradeInRequestId before service code', async () => {
      expect(await validate(orderDto({ tradeInRequestId: 42 }))).not.toHaveLength(0);
      expect(await validate(orderDto({ tradeInRequestId: 'x'.repeat(65) }))).not.toHaveLength(0);
    });
  });

  describe('trade-in credit order money path', () => {
    function arrangeCreditCreate(options: { credit?: bigint; total?: bigint; discount?: bigint; consumeCount?: number } = {}) {
      const credit = options.credit ?? 150_000_000n;
      const total = options.total ?? 908_750_000n;
      const discount = options.discount ?? 0n;
      const orderCreate = jest.fn().mockResolvedValue({ id: 'ord-credit', payments: [] });
      const tx = {
        quote: { findUnique: jest.fn().mockResolvedValue({ id: 'q1', userId: 'u1', expiresAt: new Date(Date.now() + 60_000), totalVnd: total, config: null }) },
        dealer: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', status: 'ACTIVE', name: 'Showroom', address: '1 A', city: 'HCM' }) },
        tradeInRequest: {
          findUnique: jest.fn().mockResolvedValue({ id: 'trade-1', userId: 'u1', status: 'ACCEPTED', offerVnd: credit, appliedOrderId: null }),
          updateMany: jest.fn().mockResolvedValue({ count: options.consumeCount ?? 1 }),
        },
        order: { create: orderCreate },
        vehicleTrim: { findUnique: jest.fn().mockResolvedValue(null) },
      };
      const prisma = { order: { findUnique: jest.fn().mockResolvedValue(null) }, $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => cb(tx)) };
      const deps = makeServiceWithDeps(prisma);
      if (discount > 0n) deps.marketing.validateCoupon.mockResolvedValue({ coupon: { id: 'coupon-1' }, discountVnd: discount });
      return { ...deps, prisma, tx, orderCreate };
    }

    it('reduces amount, deposit and the created payment with exact BigInt math', async () => {
      const { service, tx, orderCreate, audit } = arrangeCreditCreate();
      await service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-credit-1', tradeInRequestId: 'trade-1' });
      const data = orderCreate.mock.calls[0][0].data;
      expect(data.amountVnd).toBe(758_750_000n);
      expect(data.tradeInCreditVnd).toBe(150_000_000n);
      expect(data.tradeInRequestId).toBe('trade-1');
      expect(data.depositVnd).toBe(75_875_000n);
      expect(data.payments.create.amountVnd).toBe(75_875_000n);
      expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ id: 'trade-1', userId: 'u1', status: 'ACCEPTED', appliedOrderId: null, offerVnd: 150_000_000n }),
      }));
      expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'TRADE_IN_CREDIT_APPLIED', resourceId: 'trade-1' }));
    });

    it('applies coupon first, rejects one VND of excess credit, and never caps silently', async () => {
      const { service, tx, orderCreate } = arrangeCreditCreate({ total: 1_000_000n, discount: 100_000n, credit: 900_001n });
      await expect(service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-credit-2', couponCode: 'SALE', tradeInRequestId: 'trade-1' })).rejects.toThrow('TRADE_IN_CREDIT_EXCEEDS_ORDER');
      expect(orderCreate).not.toHaveBeenCalled();
      expect(tx.tradeInRequest.updateMany).not.toHaveBeenCalled();
    });

    it('computes deposit after coupon and credit; exact equality may produce a zero deposit', async () => {
      const { service, orderCreate } = arrangeCreditCreate({ total: 1_000_000n, discount: 100_000n, credit: 900_000n });
      await service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-credit-3', couponCode: 'SALE', tradeInRequestId: 'trade-1' });
      const data = orderCreate.mock.calls[0][0].data;
      expect(data.amountVnd).toBe(100_000n);
      expect(data.discountVnd).toBe(100_000n);
      expect(data.depositVnd).toBe(0n);
      expect(data.payments.create.amountVnd).toBe(0n);
    });

    it('rejects a lost consumption race before downstream side effects', async () => {
      const { service, tx, audit, notifications, referrals } = arrangeCreditCreate({ consumeCount: 0 });
      await expect(service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-credit-4', tradeInRequestId: 'trade-1' })).rejects.toThrow('TRADE_IN_CREDIT_UNAVAILABLE');
      expect(audit.record).not.toHaveBeenCalled();
      expect(notifications.publish).not.toHaveBeenCalled();
      expect(referrals.createForOrder).not.toHaveBeenCalled();
    });

    it('does not consume again on an exact idempotent replay naming the credit', async () => {
      const existing = { id: 'ord-credit', userId: 'u1' };
      const prisma = { order: { findUnique: jest.fn().mockResolvedValue(existing) }, $transaction: jest.fn() };
      const service = makeService(prisma);
      await expect(service.create('u1', { quoteId: 'q1', dealerId: 'd1', idempotencyKey: 'key-credit-5', tradeInRequestId: 'trade-1' })).resolves.toBe(existing);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('customer cancellation releases the exact consumed credit and audits it without clearing order history', async () => {
      const tx = {
        order: {
          findUnique: jest.fn().mockResolvedValue({ id: 'ord-credit', userId: 'u1', dealerId: 'd1', status: 'PENDING_DEPOSIT', payments: [], tradeInRequestId: 'trade-1', tradeInCreditVnd: 150_000_000n }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          update: jest.fn().mockResolvedValue({ id: 'ord-credit', status: 'CANCELLED', payments: [], refunds: [] }),
        },
        tradeInRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        refund: { findFirst: jest.fn(), create: jest.fn() },
        inventoryReservation: { findUnique: jest.fn().mockResolvedValue(null) },
        couponRedemption: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        marketingEvent: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };
      const prisma = {
        $transaction: jest.fn(async (cb: (tx2: unknown) => unknown) => {
          (tx as Record<string, unknown>).$queryRaw = jest.fn().mockResolvedValue([]);
          return cb(tx);
        }),
      };
      const { service, audit } = makeServiceWithDeps(prisma);
      await service.cancel('u1', 'CUSTOMER', 'ord-credit', 'Đổi ý');
      expect(tx.tradeInRequest.updateMany).toHaveBeenCalledWith({ where: { id: 'trade-1', appliedOrderId: 'ord-credit' }, data: { appliedOrderId: null, appliedAt: null } });
      expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'TRADE_IN_CREDIT_RELEASED', resourceId: 'trade-1' }));
      expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'ORDER_CANCELLED', meta: expect.objectContaining({ tradeInCreditReleased: true, tradeInCreditVnd: '150000000' }) }));
    });
  });

  describe('customer order detail', () => {
    const at = new Date('2026-01-02T03:04:05.000Z');
    function detailRow(overrides: Record<string, unknown> = {}) {
      return {
        id: 'ord-1',
        userId: 'u1',
        quoteId: 'q1',
        dealerId: 'd1',
        amountVnd: 900_000n,
        discountVnd: 100_000n,
        tradeInCreditVnd: 100_000n,
        tradeInRequestId: 'trade-1',
        depositVnd: 80_000n,
        campaignCode: 'CAMP1',
        referralCode: 'LV-ABC123',
        commissionRateBps: 250,
        commissionVnd: 20_000n,
        status: 'DEPOSIT_PAID',
        idempotencyKey: 'hidden-idem-key',
        createdAt: at,
        user: {
          id: 'u1',
          name: 'Khách A',
          email: 'khach@example.com',
          role: 'CUSTOMER',
          passwordHash: 'hash-secret',
          tokenVersion: 3,
        },
        dealer: {
          id: 'd1',
          name: 'AutoNova Saigon',
          province: 'Hồ Chí Minh',
          city: 'Hồ Chí Minh',
          address: '1 Đường A',
          phone: '0900000001',
          status: 'ACTIVE',
        },
        quote: {
          id: 'q1',
          totalVnd: 1_000_000n,
          config: { trimId: 'trim-1' },
          snapshot: { configuration: { modelName: 'LV-5', trimName: 'Plus' } },
          status: 'ACTIVE',
          expiresAt: new Date('2026-01-03T00:00:00.000Z'),
          createdAt: at,
        },
        payments: [
          {
            id: 'pay-1',
            provider: 'mock',
            amountVnd: 80_000n,
            status: 'SUCCEEDED',
            providerRef: 'mock_secret_ref',
            createdAt: new Date('2026-01-02T03:05:00.000Z'),
            events: [
              { id: 'ev-1', type: 'payment.succeeded', createdAt: new Date('2026-01-02T03:06:00.000Z'), raw: { secret: 'raw-secret' } },
            ],
          },
        ],
        refunds: [],
        reservation: {
          id: 'res-1',
          status: 'CONVERTED',
          expiresAt: new Date('2026-01-04T00:00:00.000Z'),
          createdAt: new Date('2026-01-02T03:04:30.000Z'),
          vehicleUnit: { id: 'unit-1', vin: 'VIN1234567890', status: 'ALLOCATED', modelId: 'm1', trimId: 'trim-1', createdAt: at },
        },
        couponRedemption: {
          id: 'cr-1',
          discountVnd: 100_000n,
          createdAt: at,
          coupon: {
            id: 'c1',
            code: 'SALE100',
            name: 'Giảm 100k',
            description: null,
            discountType: 'FIXED',
            discountValue: 100_000n,
            maxDiscountVnd: null,
            minOrderVnd: 0n,
            startsAt: at,
            endsAt: new Date('2026-02-01T00:00:00.000Z'),
            status: 'ACTIVE',
          },
        },
        referral: {
          id: 'ref-1',
          code: 'LV-ABC123',
          status: 'QUALIFIED',
          rewardType: 'CREDIT',
          rewardVnd: 500_000n,
          qualifiedAt: at,
          rewardedAt: null,
          cancelledAt: null,
          createdAt: at,
        },
        tradeInRequest: {
          id: 'trade-1',
          brand: 'VinFast',
          model: 'VFe34',
          year: 2022,
          mileageKm: 12000,
          plate: '51A-12345',
          conditionNotes: 'Xe còn tốt',
          photos: [],
          status: 'ACCEPTED',
          offerVnd: 100_000n,
          offerNote: null,
          rejectionReason: null,
          createdAt: at,
          updatedAt: at,
        },
        ...overrides,
      };
    }

    it('queries by both order id and owner id and returns the safe customer detail', async () => {
      const findFirst = jest.fn().mockResolvedValue(detailRow({ ledgerEntries: [{ id: 'led-1' }], auditLogs: [{ id: 'aud-1' }] }));
      const service = makeService({ order: { findFirst } });

      const result = await service.detail('u1', 'ord-1');

      expect(findFirst).toHaveBeenCalledWith({
        where: { id: 'ord-1', userId: 'u1' },
        include: ORDER_DETAIL_INCLUDE,
      });
      expect(result).toEqual(expect.objectContaining({
        id: 'ord-1',
        status: 'DEPOSIT_PAID',
        dealer: expect.objectContaining({ name: 'AutoNova Saigon' }),
        user: { id: 'u1', name: 'Khách A', email: 'khach@example.com', role: 'CUSTOMER' },
        campaignCode: 'CAMP1',
        referralCode: 'LV-ABC123',
      }));
      expect(result.quote?.snapshot).toEqual(expect.objectContaining({ configuration: { modelName: 'LV-5', trimName: 'Plus' } }));
      expect(result.reservation?.vehicleUnit?.vin).toBe('VIN1234567890');
      expect(result.payments[0].events).toEqual([
        { id: 'ev-1', type: 'payment.succeeded', createdAt: '2026-01-02T03:06:00.000Z' },
      ]);
      expect(result.totals).toEqual({
        quoteTotalVnd: '1000000',
        amountVnd: '900000',
        discountVnd: '100000',
        tradeInCreditVnd: '100000',
        payableVnd: '800000',
        depositVnd: '80000',
        paidVnd: '80000',
        refundPendingVnd: '0',
        refundedVnd: '0',
        outstandingDepositVnd: '0',
      });
      expect(result.timeline.map((entry) => entry.kind)).toEqual([
        'ORDER_CREATED',
        'RESERVATION_CREATED',
        'PAYMENT_CREATED',
        'PAYMENT_EVENT',
      ]);
      expect(result).not.toHaveProperty('ledgerEntries');
      expect(result).not.toHaveProperty('auditLogs');
      expect(result).not.toHaveProperty('commissionVnd');
      expect(result).not.toHaveProperty('commissionRateBps');
      expect(result).not.toHaveProperty('userId');
      const serialized = JSON.stringify(result);
      for (const secret of [
        'passwordHash',
        'tokenVersion',
        'hash-secret',
        'raw-secret',
        'mock_secret_ref',
        'hidden-idem-key',
        'providerRef',
        'led-1',
        'aud-1',
      ]) {
        expect(serialized).not.toContain(secret);
      }
    });

    it('returns the same 404 for missing and foreign orders without an ownership oracle', async () => {
      const findFirst = jest.fn().mockResolvedValue(null);
      const service = makeService({ order: { findFirst } });

      await expect(service.detail('u1', 'missing-id')).rejects.toThrow(NotFoundException);
      await expect(service.detail('u1', 'missing-id')).rejects.toThrow('Order not found');
      expect(findFirst).toHaveBeenCalledWith({
        where: { id: 'missing-id', userId: 'u1' },
        include: ORDER_DETAIL_INCLUDE,
      });
    });

    it('forwards only the authenticated user id from the controller (ADMIN is not special)', async () => {
      const detail = jest.fn().mockResolvedValue({ id: 'ord-1' });
      const controller = new OrdersController({ detail, list: jest.fn().mockResolvedValue([]) } as unknown as OrdersService);

      await controller.detail({ sub: 'u-1', role: 'ADMIN' }, 'ord-1');

      expect(detail).toHaveBeenCalledWith('u-1', 'ord-1');
    });
  });
});
