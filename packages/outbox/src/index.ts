import type { PrismaClient } from '@prisma/client';

type OutboxEvent = { id: string; type: string; payload: unknown };

const TITLES: Record<string, (payload: Record<string, unknown>) => { title: string; body: string }> = {
  TEST_DRIVE_BOOKED: (p) => ({
    title: 'Đăng ký lái thử thành công',
    body: `Lịch hẹn ${p.bookingId ?? ''} của bạn đã được xác nhận.`,
  }),
  ORDER_CREATED: (p) => ({
    title: 'Đơn đặt cọc đã tạo',
    body: `Đơn ${p.orderId ?? ''} đang chờ thanh toán đặt cọc.`,
  }),
  PAYMENT_SUCCEEDED: (p) => ({
    title: 'Đã nhận đặt cọc',
    body: `Chúng tôi đã nhận ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''}.`,
  }),
  ORDER_CANCELLED: (p) => ({
    title: 'Đơn đã bị hủy',
    body: `Đơn ${p.orderId ?? ''} đã bị hủy.${p.refundVnd ? ` Khoản hoàn tiền ${p.refundVnd} VND đang chờ xử lý.` : ''}`,
  }),
  REFUND_REQUESTED: (p) => ({
    title: 'Yêu cầu hoàn tiền đã ghi nhận',
    body: `Khoản hoàn ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''} đang chờ nhân viên duyệt.`,
  }),
  REFUND_PROCESSED: (p) => ({
    title: 'Đã hoàn tiền',
    body: `Chúng tôi đã hoàn ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''}. Vui lòng kiểm tra lại trong 1-3 ngày làm việc.`,
  }),
  REFUND_REJECTED: (p) => ({
    title: 'Yêu cầu hoàn tiền bị từ chối',
    body: `Yêu cầu hoàn ${p.amountVnd ?? ''} VND cho đơn ${p.orderId ?? ''} không được duyệt. Vui lòng liên hệ showroom để biết chi tiết.`,
  }),
};

/**
 * Default lifetime of a PROCESSING claim before another dispatch may reclaim
 * the event. Claims left behind by a crashed worker are returned to PENDING so
 * those events stay retryable instead of being stuck forever.
 */
const DEFAULT_CLAIM_LEASE_MS = 5 * 60_000;

/**
 * Turns pending outbox events into notifications.
 *
 * Each event is first claimed atomically: a single `updateMany` flips the row
 * from PENDING to PROCESSING only while it is still PENDING, so when several
 * workers (or the admin endpoint) dispatch at the same time, exactly one of them
 * wins each event and no notification is ever duplicated. While PROCESSING the
 * row's `processedAt` doubles as the claim timestamp; it is cleared again if the
 * event fails or the claim is released.
 *
 * A claimed event is only marked PROCESSED after its notification row exists, and
 * the two writes share one transaction. Both the API's admin endpoint and the
 * background worker call this same function.
 */
export async function dispatchOutbox(prisma: PrismaClient, limit = 100, claimLeaseMs = DEFAULT_CLAIM_LEASE_MS): Promise<{ pending: number; processed: number }> {
  // Reclaim claims abandoned by a crashed worker (lease expired).
  await prisma.outboxEvent.updateMany({
    where: { status: 'PROCESSING', processedAt: { lt: new Date(Date.now() - claimLeaseMs) } },
    data: { status: 'PENDING', processedAt: null },
  });

  const events: OutboxEvent[] = await prisma.outboxEvent.findMany({
    where: { status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  let processed = 0;
  for (const event of events) {
    // Atomic claim: this UPDATE only matches while the row is still PENDING,
    // so a concurrent dispatch that claimed the event first makes count 0.
    const claim = await prisma.outboxEvent.updateMany({
      where: { id: event.id, status: 'PENDING' },
      data: { status: 'PROCESSING', processedAt: new Date() },
    });
    if (claim.count === 0) continue;

    const builder = TITLES[event.type];
    if (!builder) {
      await prisma.outboxEvent.update({ where: { id: event.id }, data: { status: 'FAILED', attempts: { increment: 1 }, processedAt: null } });
      continue;
    }
    const payload = (event.payload ?? {}) as Record<string, unknown>;
    const { title, body } = builder(payload);
    try {
      await prisma.$transaction([
        prisma.notification.create({ data: { userId: (payload.userId as string) ?? null, type: event.type, title, body } }),
        prisma.outboxEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date() } }),
      ]);
      processed += 1;
    } catch (error) {
      // Release the claim (best effort) so the event goes back to PENDING and is retried.
      await prisma.outboxEvent
        .updateMany({ where: { id: event.id, status: 'PROCESSING' }, data: { status: 'PENDING', processedAt: null } })
        .catch(() => undefined);
      throw error;
    }
  }
  return { pending: events.length, processed };
}
