import { BadRequestException, UnauthorizedException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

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
  } as unknown as PrismaService;
  const svc = new PaymentsService(prisma, notifications as never, audit as never, settlement as never, referrals as never);
  return { svc, prisma, notifications, audit, settlement, referrals };
}

function signed(svc: PaymentsService, evt: object) {
  const body = JSON.stringify(evt);
  return { body, signature: svc.sign(body) };
}

describe('PaymentsService.handleWebhook state guards', () => {
  const baseEvent = { id: 'evt-1', type: 'payment.succeeded', paymentId: 'pay-1', amountVnd: '100000' };

  function makeTx(overrides: Record<string, any> = {}) {
    return {
      paymentEvent: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      payment: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pay-1', orderId: 'ord-1', amountVnd: 100000n, status: 'CREATED', order: { id: 'ord-1', userId: 'u1', status: 'PENDING_DEPOSIT', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n } }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      ...overrides,
    };
  }

  it('rejects a bad signature', async () => {
    const { svc } = makeService(makeTx());
    await expect(svc.handleWebhook('{"id":"e1"}', 'deadbeef')).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a non-numeric amountVnd instead of throwing a 500', async () => {
    const { svc } = makeService(makeTx());
    const { body, signature } = signed(svc, { ...baseEvent, amountVnd: 'abc' });
    await expect(svc.handleWebhook(body, signature)).rejects.toThrow(BadRequestException);
  });

  it('treats a replayed provider event as a duplicate without mutating state', async () => {
    const tx = makeTx({ paymentEvent: { findUnique: jest.fn().mockResolvedValue({ id: 'evt-1' }), create: jest.fn() } });
    const { svc, notifications } = makeService(tx);
    const { body, signature } = signed(svc, baseEvent);
    await expect(svc.handleWebhook(body, signature)).resolves.toEqual({ duplicate: true });
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(notifications.publishEmail).not.toHaveBeenCalled();
  });

  it('rejects an amount mismatch', async () => {
    const tx = makeTx();
    const { svc } = makeService(tx);
    const { body, signature } = signed(svc, { ...baseEvent, amountVnd: '99999' });
    await expect(svc.handleWebhook(body, signature)).rejects.toThrow(BadRequestException);
    expect(tx.payment.updateMany).not.toHaveBeenCalled();
  });

  it('claims the payment with a conditional update and only moves a PENDING_DEPOSIT order', async () => {
    const tx = makeTx();
    const { svc, notifications, referrals } = makeService(tx);
    const { body, signature } = signed(svc, baseEvent);
    await expect(svc.handleWebhook(body, signature)).resolves.toEqual({ ok: true });
    // The claim is tied to BOTH states: the payment must be CREATED and its
    // order must still await the deposit.
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'CREATED', order: { status: 'PENDING_DEPOSIT' } },
      data: { status: 'SUCCEEDED' },
    });
    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'DEPOSIT_PAID' } });
    expect(referrals.qualifyForOrder).toHaveBeenCalledWith(tx, 'ord-1');
    expect(notifications.notify).toHaveBeenCalledWith('u1', 'ORDER_DEPOSIT_PAID', 'Đặt cọc thành công', 'Đơn hàng ord-1 đã được xác nhận đặt cọc 100.000 ₫.', '/me?tab=orders', tx);
    expect(notifications.publishEmail).toHaveBeenCalledWith(tx, 'PAYMENT_SUCCEEDED', { userId: 'u1', orderId: 'ord-1', amountVnd: '100000' });
  });

  it('routes a late capture for a CANCELLED order into the refund pipeline, never SUCCEEDED', async () => {
    const refundCreate = jest.fn().mockResolvedValue({});
    const tx = makeTx({
      payment: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'pay-1', orderId: 'ord-1', amountVnd: 100000n, status: 'CREATED',
          order: { id: 'ord-1', userId: 'u1', status: 'CANCELLED', dealerId: 'dealer-1', amountVnd: 1000000n, discountVnd: 0n },
        }),
        // First claim fails (the order no longer awaits the deposit); the
        // second CREATED -> REFUND_PENDING claim is the one this transaction
        // wins, so the refund row is created exactly once.
        updateMany: jest.fn().mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 }),
      },
      refund: { findFirst: jest.fn().mockResolvedValue(null), create: refundCreate },
      order: { updateMany: jest.fn() },
    });
    const { svc, notifications, referrals } = makeService(tx);
    const { body, signature } = signed(svc, baseEvent);
    await expect(svc.handleWebhook(body, signature)).resolves.toEqual({ ok: true });
    // The captured money is never counted as collected: the payment flips to
    // REFUND_PENDING and a REQUESTED refund row is created for staff.
    expect(tx.payment.updateMany).toHaveBeenLastCalledWith({ where: { id: 'pay-1', status: 'CREATED' }, data: { status: 'REFUND_PENDING' } });
    expect(refundCreate).toHaveBeenCalledWith({ data: { orderId: 'ord-1', amountVnd: 100000n, reason: 'Captured after order cancellation', status: 'REQUESTED' } });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(referrals.qualifyForOrder).not.toHaveBeenCalled();
    expect(notifications.publish).toHaveBeenCalledWith(tx, 'REFUND_REQUESTED', { userId: 'u1', orderId: 'ord-1', amountVnd: '100000' });
  });

  it('refuses to flip a REFUND_PENDING payment back to SUCCEEDED', async () => {
    const tx = makeTx({
      payment: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pay-1', orderId: 'ord-1', amountVnd: 100000n, status: 'REFUND_PENDING', order: { id: 'ord-1', userId: 'u1', status: 'CANCELLED' } }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });
    const { svc } = makeService(tx);
    const { body, signature } = signed(svc, baseEvent);
    await expect(svc.handleWebhook(body, signature)).rejects.toThrow(BadRequestException);
  });
});
