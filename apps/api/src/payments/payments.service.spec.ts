import { PaymentsService } from './payments.service';

function makeService(tx: Record<string, any>) {
  const notifications = { publish: jest.fn().mockResolvedValue(undefined) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const settlement = { accrueForOrder: jest.fn().mockResolvedValue(undefined), reverseForOrder: jest.fn() };
  const prisma = { $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(tx)) };
  const svc = new PaymentsService(prisma as never, notifications as never, audit as never, settlement as never);
  return { svc, notifications, audit, settlement };
}

describe('PaymentsService', () => {
  const notifications = { publish: jest.fn() } as never;
  const audit = { record: jest.fn() } as never;
  const settlement = { accrueForOrder: jest.fn(), reverseForOrder: jest.fn() } as never;
  const svc = new PaymentsService({} as never, notifications, audit, settlement);

  it('sign + verify roundtrip', () => {
    const body = '{"id":"e1"}';
    const sig = svc.sign(body);
    expect(svc.verify(body, sig)).toBe(true);
    expect(svc.verify(body, sig.slice(0, -1) + '0')).toBe(false);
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
    const { svc: service, settlement: settlementMock } = makeService(tx);
    const result = await service.completeMockPayment('u1', 'pay-1');
    expect(tx.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', status: 'CREATED', order: { status: 'PENDING_DEPOSIT' } },
      data: { status: 'SUCCEEDED' },
    });
    expect(tx.order.updateMany).toHaveBeenCalledWith({ where: { id: 'ord-1', status: 'PENDING_DEPOSIT' }, data: { status: 'DEPOSIT_PAID' } });
    expect(settlementMock.accrueForOrder).toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, orderStatus: 'DEPOSIT_PAID' });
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
    };
    const { svc: service, settlement: settlementMock, notifications: notificationsMock } = makeService(tx);
    const result = await service.completeMockPayment('u1', 'pay-1');
    expect(result).toMatchObject({ ok: true, orderStatus: 'CANCELLED', refundRequested: true });
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(settlementMock.accrueForOrder).not.toHaveBeenCalled();
    expect(tx.refund.create).toHaveBeenCalledWith({
      data: { orderId: 'ord-1', amountVnd: 100000n, reason: 'Captured after order cancellation', status: 'REQUESTED' },
    });
    expect(notificationsMock.publish).toHaveBeenCalledWith(tx, 'REFUND_REQUESTED', expect.objectContaining({ orderId: 'ord-1' }));
  });
});
