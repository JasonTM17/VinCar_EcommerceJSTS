import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PaymentsService } from './payments.service';

function makeService(tx: Record<string, any>) {
  const notifications = { publish: jest.fn().mockResolvedValue(undefined), publishEmail: jest.fn().mockResolvedValue(undefined), notify: jest.fn().mockResolvedValue({}) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const settlement = { accrueForOrder: jest.fn().mockResolvedValue(undefined), reverseForOrder: jest.fn() };
  const referrals = { qualifyForOrder: jest.fn().mockResolvedValue({ qualified: false }) };
  const prisma = {
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => {
      if (tx && !('$queryRaw' in tx)) tx.$queryRaw = jest.fn().mockResolvedValue([]);
      return cb(tx);
    }),
  };
  const svc = new PaymentsService(prisma as never, notifications as never, audit as never, settlement as never, referrals as never);
  return { svc, notifications, audit, settlement, referrals, prisma };
}

describe('PaymentsService', () => {
  const notifications = { publish: jest.fn() } as never;
  const audit = { record: jest.fn() } as never;
  const settlement = { accrueForOrder: jest.fn(), reverseForOrder: jest.fn() } as never;
  const referrals = { qualifyForOrder: jest.fn() } as never;
  const svc = new PaymentsService({} as never, notifications, audit, settlement, referrals);

  it('sign + verify roundtrip', () => {
    const body = '{"id":"e1"}';
    const sig = svc.sign(body);
    expect(svc.verify(body, sig)).toBe(true);
    expect(svc.verify(body, sig.slice(0, -1) + '0')).toBe(false);
  });

  it('fails closed outside dev/test when the webhook secret is unset or still the mock default', () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const originalSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.NODE_ENV = 'production';
    delete process.env.PAYMENT_WEBHOOK_SECRET;
    try {
      expect(() => svc.sign('{"id":"e1"}')).toThrow(/PAYMENT_WEBHOOK_SECRET is required outside development\/test/);

      process.env.PAYMENT_WEBHOOK_SECRET = 'mock-secret';
      expect(() => svc.sign('{"id":"e1"}')).toThrow(/must not use the insecure default value/);

      process.env.PAYMENT_WEBHOOK_SECRET = 'a-real-webhook-secret';
      expect(() => svc.sign('{"id":"e1"}')).not.toThrow();
    } finally {
      if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalNodeEnv;
      if (originalSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
      else process.env.PAYMENT_WEBHOOK_SECRET = originalSecret;
    }
  });

  it.each(['production', 'staging', undefined] as const)(
    'keeps mock payments disabled when NODE_ENV is %s and MOCK_PAYMENTS_ENABLED is not true',
    async (nodeEnv) => {
      const originalNodeEnv = process.env.NODE_ENV;
      const originalMockPaymentsEnabled = process.env.MOCK_PAYMENTS_ENABLED;
      if (nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = nodeEnv;
      process.env.MOCK_PAYMENTS_ENABLED = 'false';
      try {
        const { svc: service, prisma } = makeService({});
        const error = await service.completeMockPayment('u1', 'pay-1').catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(NotFoundException);
        expect((error as NotFoundException).getResponse()).toEqual({
          statusCode: 404,
          error: 'Not Found',
          code: 'PAYMENT_NOT_AVAILABLE',
          message: 'Mock payments are disabled',
        });
        expect(prisma.$transaction).not.toHaveBeenCalled();
      } finally {
        if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = originalNodeEnv;
        if (originalMockPaymentsEnabled === undefined) delete process.env.MOCK_PAYMENTS_ENABLED;
        else process.env.MOCK_PAYMENTS_ENABLED = originalMockPaymentsEnabled;
      }
    },
  );

  it('routes webhook capture to refund review if order transitioned away after payment claim', async () => {
    const evt = { id: 'evt-late-belt', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' };
    const body = JSON.stringify(evt);
    const payment = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      status: 'CREATED',
      order: { id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const tx = {
      paymentEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 }),
      },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      refund: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
    };
    const { svc: service, settlement: settlementMock, notifications, audit } = makeService(tx);

    await expect(service.handleWebhook(body, service.sign(body))).resolves.toEqual({ ok: true });
    expect(tx.payment.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'pay-1', status: 'SUCCEEDED' },
      data: { status: 'REFUND_PENDING' },
    });
    expect(tx.refund.create).toHaveBeenCalledWith({
      data: { orderId: 'ord-1', amountVnd: 100000n, reason: 'Captured after order cancellation', status: 'REQUESTED' },
    });
    expect(settlementMock.accrueForOrder).not.toHaveBeenCalled();
    expect(notifications.publish).toHaveBeenCalledWith(tx, 'REFUND_REQUESTED', expect.objectContaining({ orderId: 'ord-1' }));
    expect(audit.record).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'REFUND_REQUESTED' }));
    expect(audit.record).not.toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'PAYMENT_SUCCEEDED' }));
  });

  it('mock checkout claims payment and order atomically before accruing settlement', async () => {
    const payment = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      status: 'CREATED',
      order: { id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const tx = {
      payment: { findUnique: jest.fn().mockResolvedValue(payment), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      paymentEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const { svc: service, settlement: settlementMock, notifications: notificationsMock, referrals: referralsMock } = makeService(tx);
    const result = await service.completeMockPayment('u1', 'pay-1');
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'CREATED', order: { status: 'PENDING_DEPOSIT' } },
      data: { status: 'SUCCEEDED' },
    });
    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'DEPOSIT_PAID' } });
    expect(settlementMock.accrueForOrder).toHaveBeenCalled();
    expect(referralsMock.qualifyForOrder).toHaveBeenCalledWith(tx, 'ord-1');
    expect(notificationsMock.notify).toHaveBeenCalledWith('u1', 'ORDER_DEPOSIT_PAID', 'Đặt cọc thành công', 'Đơn hàng ord-1 đã được xác nhận đặt cọc 100.000 ₫.', '/me?tab=orders', tx);
    expect(notificationsMock.publishEmail).toHaveBeenCalledWith(tx, 'PAYMENT_SUCCEEDED', { userId: 'u1', orderId: 'ord-1', amountVnd: '100000' });
    expect(result).toMatchObject({ ok: true, orderStatus: 'DEPOSIT_PAID' });
  });

  it('mock checkout replay reports the paid order status for client recovery', async () => {
    const payment = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      status: 'SUCCEEDED',
      order: { id: 'ord-1', userId: 'u1', status: 'DEPOSIT_PAID', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const tx = {
      payment: { findUnique: jest.fn().mockResolvedValue(payment), updateMany: jest.fn() },
      order: { updateMany: jest.fn() },
    };
    const { svc: service, settlement: settlementMock, referrals: referralsMock, notifications: notificationsMock } = makeService(tx);

    const result = await service.completeMockPayment('u1', 'pay-1');

    expect(result).toMatchObject({ ok: true, alreadyPaid: true, orderStatus: 'DEPOSIT_PAID' });
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(settlementMock.accrueForOrder).not.toHaveBeenCalled();
    expect(referralsMock.qualifyForOrder).not.toHaveBeenCalled();
    expect(notificationsMock.publishEmail).not.toHaveBeenCalled();
  });

  it('mock checkout cannot resurrect a cancelled order and routes the capture to refund review', async () => {
    const stale = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      status: 'CREATED',
      order: { id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const current = { ...stale, order: { ...stale.order, status: 'CANCELLED' } };
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValueOnce(stale).mockResolvedValueOnce(current),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 }),
      },
      order: { updateMany: jest.fn() },
      refund: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      paymentEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const { svc: service, settlement: settlementMock, notifications: notificationsMock, referrals: referralsMock } = makeService(tx);
    const result = await service.completeMockPayment('u1', 'pay-1');
    expect(result).toMatchObject({ ok: true, orderStatus: 'CANCELLED', refundRequested: true });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(settlementMock.accrueForOrder).not.toHaveBeenCalled();
    expect(referralsMock.qualifyForOrder).not.toHaveBeenCalled();
    expect(tx.refund.create).toHaveBeenCalledWith({
      data: { orderId: 'ord-1', amountVnd: 100000n, reason: 'Captured after order cancellation', status: 'REQUESTED' },
    });
    // The capture is money movement and must leave a provider-style audit
    // event even when it lands after cancellation — same as the webhook path.
    expect(tx.paymentEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        paymentId: 'pay-1',
        type: 'payment.succeeded',
        raw: expect.objectContaining({ lateCapture: true, orderStatus: 'CANCELLED' }),
      }),
    });
    expect(notificationsMock.publish).toHaveBeenCalledWith(tx, 'REFUND_REQUESTED', expect.objectContaining({ orderId: 'ord-1' }));
  });

  it('treats a provider-event unique conflict as an idempotent duplicate', async () => {
    const evt = { id: 'evt-race', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' };
    const body = JSON.stringify(evt);
    const payment = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      status: 'SUCCEEDED',
      order: { id: 'ord-1', userId: 'u1', status: 'DEPOSIT_PAID', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const conflict = Object.assign(new Error('Unique constraint failed'), {
      code: 'P2002',
      meta: { target: ['providerEventId'] },
    });
    const tx = {
      paymentEvent: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(conflict),
      },
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      order: { updateMany: jest.fn() },
    };
    const { svc: service } = makeService(tx);
    const logger = (service as unknown as { logger: { warn: (message: string) => void } }).logger;
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    await expect(service.handleWebhook(body, service.sign(body))).resolves.toEqual({ duplicate: true });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('evt-race'));
  });

  it('does not touch payment or order state for a second identical webhook', async () => {
    const evt = { id: 'evt-duplicate', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' };
    const body = JSON.stringify(evt);
    const tx = {
      paymentEvent: {
        findUnique: jest.fn().mockResolvedValue({ providerEventId: evt.id }),
        create: jest.fn(),
      },
      payment: { findUnique: jest.fn(), updateMany: jest.fn() },
      order: { updateMany: jest.fn() },
    };
    const { svc: service } = makeService(tx);

    await expect(service.handleWebhook(body, service.sign(body))).resolves.toEqual({ duplicate: true });
    expect(tx.payment.findUnique).not.toHaveBeenCalled();
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.paymentEvent.create).not.toHaveBeenCalled();
  });

  it('does not create a second refund when a concurrent late capture loses the claim', async () => {
    const evt = { id: 'evt-late-race', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' };
    const body = JSON.stringify(evt);
    const payment = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      // Stale read: another transaction already moved this payment on.
      status: 'CREATED',
      order: { id: 'ord-1', userId: 'u1', status: 'CANCELLED', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const tx = {
      paymentEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      payment: { findUnique: jest.fn().mockResolvedValue(payment), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      order: { updateMany: jest.fn() },
      refund: { findFirst: jest.fn(), create: jest.fn() },
    };
    const { svc: service, notifications, audit } = makeService(tx);

    await expect(service.handleWebhook(body, service.sign(body))).resolves.toEqual({ ok: true });
    expect(tx.refund.findFirst).not.toHaveBeenCalled();
    expect(tx.refund.create).not.toHaveBeenCalled();
    expect(notifications.publish).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('swallows a P2002 unique conflict on Refund.orderId idempotently during late capture', async () => {
    const evt = { id: 'evt-refund-p2002', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' };
    const body = JSON.stringify(evt);
    const payment = {
      id: 'pay-1',
      orderId: 'ord-1',
      amountVnd: 100000n,
      status: 'CREATED',
      order: { id: 'ord-1', userId: 'u1', status: 'CANCELLED', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
    };
    const refundConflict = Object.assign(new Error('Unique constraint failed'), {
      code: 'P2002',
      meta: { target: ['orderId'] },
    });
    const tx = {
      paymentEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 }),
      },
      order: { updateMany: jest.fn() },
      refund: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockRejectedValue(refundConflict) },
    };
    const { svc: service } = makeService(tx);

    await expect(service.handleWebhook(body, service.sign(body))).resolves.toEqual({ ok: true });
    expect(tx.refund.create).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid webhook signature with 401 before opening a transaction', async () => {
    const body = JSON.stringify({ id: 'evt-unauthorized', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' });
    const { svc: service, prisma } = makeService({});
    const signature = service.sign(body);
    const badSignature = `${signature.startsWith('0') ? '1' : '0'}${signature.slice(1)}`;

    await expect(service.handleWebhook(body, badSignature)).rejects.toMatchObject({ status: 401 });
    await expect(service.handleWebhook(body, badSignature)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
