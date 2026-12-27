import { createHmac, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { isDevOrTestEnv } from '../common/env';
import { formatVndVi } from '../notifications/notification-copy';
import { AuditService } from '../audit/audit.service';
import { SettlementService } from '../settlement/settlement.service';
import { ReferralService } from '../referral/referral.service';
import { PrismaService } from '../prisma/prisma.service';

const MOCK_PAYMENTS_DISABLED_RESPONSE = {
  statusCode: 404,
  error: 'Not Found',
  code: 'PAYMENT_NOT_AVAILABLE',
  message: 'Mock payments are disabled',
} as const;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly settlement: SettlementService,
    private readonly referrals: ReferralService,
  ) {}
  sign(body: string) { return createHmac('sha256', this.webhookSecret()).update(body).digest('hex'); }

  /**
   * Same fail-fast policy as assertRequiredEnv, repeated at the crypto boundary:
   * a future boot-path regression must never silently restore the mock secret.
   */
  private webhookSecret() {
    const configured = process.env.PAYMENT_WEBHOOK_SECRET;
    const insecureDefaultAllowed = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
    if (!configured) {
      if (insecureDefaultAllowed) return 'mock-secret';
      throw new Error(`PAYMENT_WEBHOOK_SECRET is required outside development/test (NODE_ENV=${process.env.NODE_ENV ?? '<unset>'})`);
    }
    if (!insecureDefaultAllowed && configured === 'mock-secret') {
      throw new Error(`PAYMENT_WEBHOOK_SECRET must not use the insecure default value 'mock-secret' outside development/test (NODE_ENV=${process.env.NODE_ENV ?? '<unset>'})`);
    }
    return configured;
  }

  verify(body: string, signature: string) {
    const expected = this.sign(body);
    if (signature.length !== expected.length) return false;
    return timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }

  /**
   * Development/demo checkout completion. Unlike the public webhook this endpoint
   * requires the buyer's JWT and ownership of the order; production deployments must
   * disable it explicitly unless they are still running the sandbox provider.
   */
  async completeMockPayment(userId: string, paymentId: string) {
    if (!isDevOrTestEnv(process.env.NODE_ENV) && process.env.MOCK_PAYMENTS_ENABLED !== 'true') {
      throw new NotFoundException(MOCK_PAYMENTS_DISABLED_RESPONSE);
    }

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const payment = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
      if (!payment) throw new NotFoundException('Payment not found');
      if (payment.order.userId !== userId) throw new ForbiddenException('Not your payment');
      // Serialize with order cancel, expiry, and webhook capture on the Order row.
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${payment.orderId} FOR UPDATE`;

      if (payment.status === 'SUCCEEDED' && payment.order.status === 'DEPOSIT_PAID') {
        return { ok: true, alreadyPaid: true, paymentId: payment.id, orderId: payment.orderId, orderStatus: 'DEPOSIT_PAID' };
      }
      if (payment.status !== 'CREATED') {
        throw new BadRequestException(`Payment cannot be completed from status ${payment.status}/${payment.order.status}`);
      }

      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: 'CREATED', order: { status: 'PENDING_DEPOSIT' } },
        data: { status: 'SUCCEEDED' },
      });
      if (claimed.count === 0) {
        const current = await tx.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
        if (current?.status === 'SUCCEEDED' && current.order.status === 'DEPOSIT_PAID') {
          return { ok: true, alreadyPaid: true, paymentId: current.id, orderId: current.orderId, orderStatus: 'DEPOSIT_PAID' };
        }
        if (current?.status === 'CREATED' && current.order.status === 'CANCELLED') {
          const refundClaim = await tx.payment.updateMany({ where: { id: current.id, status: 'CREATED' }, data: { status: 'REFUND_PENDING' } });
          if (refundClaim.count > 0) {
            const existingRefund = await tx.refund.findFirst({ where: { orderId: current.orderId } });
            if (!existingRefund) {
              await this.createRefundIdempotent(tx, current.orderId, current.amountVnd, 'Captured after order cancellation');
            }
            // The capture is real money movement even when it lands after
            // cancellation: record the same provider-style audit event the
            // normal mock path and the webhook path both write, so the
            // payment timeline never shows a capture with no event trail.
            const lateEventId = `mock-checkout-${current.id}`;
            await tx.paymentEvent.create({
              data: {
                paymentId: current.id,
                providerEventId: lateEventId,
                type: 'payment.succeeded',
                raw: {
                  id: lateEventId,
                  type: 'payment.succeeded',
                  paymentId: current.id,
                  amountVnd: current.amountVnd.toString(),
                  source: 'mock-checkout',
                  lateCapture: true,
                  orderStatus: current.order.status,
                },
              },
            });
            await this.notifications.publish(tx, 'REFUND_REQUESTED', {
              userId,
              orderId: current.orderId,
              amountVnd: current.amountVnd.toString(),
            });
            await this.audit.record(tx, {
              actorId: userId,
              action: 'REFUND_REQUESTED',
              resource: 'Payment',
              resourceId: current.id,
              meta: { amountVnd: current.amountVnd.toString(), orderId: current.orderId, reason: 'late capture on a cancelled order', source: 'mock-checkout' },
            });
            return { ok: true, paymentId: current.id, orderId: current.orderId, orderStatus: current.order.status, refundRequested: true };
          }
        }
        throw new BadRequestException('Payment state changed; refresh and retry');
      }

      const transitioned = await tx.order.updateMany({ where: { id: payment.orderId, status: 'PENDING_DEPOSIT' }, data: { status: 'DEPOSIT_PAID' } });
      if (transitioned.count === 0) throw new BadRequestException('Order state changed; refresh and retry');
      // Revenue realization point: accrue the platform commission and credit
      // the dealer ledger atomically with the status change.
      await this.settlement.accrueForOrder(tx, {
        orderId: payment.orderId,
        dealerId: payment.order.dealerId,
        netAmountVnd: payment.order.amountVnd - payment.order.discountVnd,
      });
      // Referral qualification rides the same atomic deposit-paid transition;
      // without a successful order transition above this line is never reached.
      await this.referrals.qualifyForOrder(tx, payment.orderId);
      const providerEventId = `mock-checkout-${payment.id}`;
      const raw = { id: providerEventId, type: 'payment.succeeded', paymentId: payment.id, amountVnd: payment.amountVnd.toString(), source: 'mock-checkout' };
      await tx.paymentEvent.create({
        data: { paymentId: payment.id, providerEventId, type: 'payment.succeeded', raw },
      });
      await this.notifications.notify(
        userId,
        'ORDER_DEPOSIT_PAID',
        'Đặt cọc thành công',
        `Đơn hàng ${payment.orderId} đã được xác nhận đặt cọc ${formatVndVi(payment.amountVnd)}.`,
        '/me?tab=orders',
        tx,
      );
      await this.notifications.publishEmail(tx, 'PAYMENT_SUCCEEDED', {
        userId,
        orderId: payment.orderId,
        amountVnd: payment.amountVnd.toString(),
      });
      await this.audit.record(tx, {
        actorId: userId,
        action: 'PAYMENT_SUCCEEDED',
        resource: 'Payment',
        resourceId: payment.id,
        meta: { providerEventId, amountVnd: payment.amountVnd.toString(), orderId: payment.orderId, source: 'mock-checkout' },
      });
      return { ok: true, paymentId: payment.id, orderId: payment.orderId, orderStatus: 'DEPOSIT_PAID' };
    });
  }

  async handleWebhook(rawBody: string, signature: string) {
    if (!this.verify(rawBody, signature)) throw new UnauthorizedException('Invalid signature');
    const evt = JSON.parse(rawBody) as { id: string; type: string; paymentId: string; amountVnd: string };
    if (!evt?.id || !evt?.paymentId) throw new BadRequestException('Invalid event');
    if (evt.type === 'payment.succeeded' && (typeof evt.amountVnd !== 'string' || !/^\d+$/.test(evt.amountVnd))) {
      throw new BadRequestException('Invalid amountVnd');
    }

    try {
      return await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const dup = await tx.paymentEvent.findUnique({ where: { providerEventId: evt.id } });
        if (dup) return { duplicate: true };
        const payment = await tx.payment.findUnique({ where: { id: evt.paymentId }, include: { order: true } });
        if (!payment) throw new BadRequestException('Payment not found');
        // Serialize with order cancel, expiry, and mock capture on the Order row.
        await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${payment.orderId} FOR UPDATE`;
        // True only when THIS event captured the deposit (first-time claim);
        // provider replays with a new event id must not re-notify. depositPaid is
        // narrower still: the customer ORDER_DEPOSIT_PAID inbox row is written
        // only when the order transition itself is claimed inside this transaction.
        let succeeded = false;
        let depositPaid = false;
        if (evt.type === 'payment.succeeded') {
          if (BigInt(evt.amountVnd) !== payment.amountVnd) throw new BadRequestException('Amount mismatch');
          // Atomic claim tied to both states: only a CREATED payment can succeed
          // AND only while its order still awaits the deposit. This closes the
          // late-capture hole: a provider event arriving after the order was
          // cancelled can never mark the money as collected.
          const claimed = await tx.payment.updateMany({
            where: { id: payment.id, status: 'CREATED', order: { status: 'PENDING_DEPOSIT' } },
            data: { status: 'SUCCEEDED' },
          });
          if (claimed.count > 0) {
            // Only a still-pending order may move to DEPOSIT_PAID; a cancelled order
            // must never be resurrected by a late provider event.
            const transitioned = await tx.order.updateMany({ where: { id: payment.orderId, status: 'PENDING_DEPOSIT' }, data: { status: 'DEPOSIT_PAID' } });
            if (transitioned.count > 0) {
              succeeded = true;
              depositPaid = true;
              // Revenue realization point (webhook path): accrue commission and
              // credit the dealer ledger. Idempotent, so provider replays are safe.
              await this.settlement.accrueForOrder(tx, {
                orderId: payment.orderId,
                dealerId: payment.order.dealerId,
                netAmountVnd: payment.order.amountVnd - payment.order.discountVnd,
              });
              // Provider replays are safe here: ReferralService only claims a
              // row that is still PENDING, and late captures on cancelled orders
              // never reach this branch because the order transition failed.
              await this.referrals.qualifyForOrder(tx, payment.orderId);
            } else {
              // Belt-and-suspenders: if the order transitioned away from
              // PENDING_DEPOSIT concurrently, never leave a SUCCEEDED payment on
              // a cancelled order without routing the capture to refund review.
              await tx.payment.updateMany({
                where: { id: payment.id, status: 'SUCCEEDED' },
                data: { status: 'REFUND_PENDING' },
              });
              const existingRefund = await tx.refund.findFirst({ where: { orderId: payment.orderId } });
              if (!existingRefund) {
                await this.createRefundIdempotent(tx, payment.orderId, payment.amountVnd, 'Captured after order cancellation');
              }
              await this.notifications.publish(tx, 'REFUND_REQUESTED', { userId: payment.order.userId, orderId: payment.orderId, amountVnd: evt.amountVnd });
              await this.audit.record(tx, {
                actorId: null,
                action: 'REFUND_REQUESTED',
                resource: 'Payment',
                resourceId: payment.id,
                meta: { providerEventId: evt.id, amountVnd: evt.amountVnd, orderId: payment.orderId, reason: 'late capture on a cancelled order' },
              });
            }
          } else if (payment.status === 'CREATED') {
            // The order moved on (e.g. cancelled) while the provider held the
            // capture. The money WAS taken, so it must surface as a refund
            // request instead of a collected deposit — exactly like the
            // cancellation of an already-paid order.
            // Claim the CREATED -> REFUND_PENDING transition atomically and act
            // only when this transaction won it: two concurrent provider events
            // (or a webhook racing the mock checkout) would otherwise both read
            // CREATED and each create a REFUND row for a single capture.
            const refundClaim = await tx.payment.updateMany({
              where: { id: payment.id, status: 'CREATED' },
              data: { status: 'REFUND_PENDING' },
            });
            if (refundClaim.count > 0) {
            const existingRefund = await tx.refund.findFirst({ where: { orderId: payment.orderId } });
            if (!existingRefund) {
              await this.createRefundIdempotent(tx, payment.orderId, payment.amountVnd, 'Captured after order cancellation');
            }
            await this.notifications.publish(tx, 'REFUND_REQUESTED', { userId: payment.order.userId, orderId: payment.orderId, amountVnd: evt.amountVnd });
            await this.audit.record(tx, {
              actorId: null,
              action: 'REFUND_REQUESTED',
              resource: 'Payment',
              resourceId: payment.id,
              meta: { providerEventId: evt.id, amountVnd: evt.amountVnd, orderId: payment.orderId, reason: 'late capture on a cancelled order' },
            });
            }
          } else if (payment.status !== 'SUCCEEDED') {
            throw new BadRequestException(`Payment cannot succeed from status ${payment.status}`);
          }
          // A payment already SUCCEEDED is a provider replay with a new event id:
          // fall through so the event row is still recorded below.
        }
        await tx.paymentEvent.create({ data: { paymentId: payment.id, providerEventId: evt.id, type: evt.type, raw: evt } });
        if (succeeded) {
          if (depositPaid) {
            await this.notifications.notify(
              payment.order.userId,
              'ORDER_DEPOSIT_PAID',
              'Đặt cọc thành công',
              `Đơn hàng ${payment.orderId} đã được xác nhận đặt cọc ${formatVndVi(evt.amountVnd)}.`,
              '/me?tab=orders',
              tx,
            );
            await this.notifications.publishEmail(tx, 'PAYMENT_SUCCEEDED', {
              userId: payment.order.userId,
              orderId: payment.orderId,
              amountVnd: evt.amountVnd,
            });
          }
          await this.audit.record(tx, {
            actorId: payment.order.userId,
            action: 'PAYMENT_SUCCEEDED',
            resource: 'Payment',
            resourceId: payment.id,
            meta: { providerEventId: evt.id, amountVnd: evt.amountVnd, orderId: payment.orderId },
          });
        }
        return { ok: true };
      });
    } catch (error) {
      if (this.isProviderEventUniqueConflict(error)) {
        this.logger.warn(`Duplicate payment provider event ${evt.id} acknowledged after a concurrent insert conflict`);
        return { duplicate: true };
      }
      throw error;
    }
  }

  private async createRefundIdempotent(
    tx: Prisma.TransactionClient,
    orderId: string,
    amountVnd: bigint,
    reason: string,
  ): Promise<void> {
    try {
      await tx.refund.create({ data: { orderId, amountVnd, reason, status: 'REQUESTED' } });
    } catch (error) {
      if (this.isRefundOrderUniqueConflict(error)) return;
      throw error;
    }
  }

  private isRefundOrderUniqueConflict(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as { code?: unknown; meta?: { target?: unknown }; message?: unknown };
    if (candidate.code !== 'P2002') return false;
    const target = candidate.meta?.target;
    const targetText = Array.isArray(target) ? target.join(',') : typeof target === 'string' ? target : '';
    const message = typeof candidate.message === 'string' ? candidate.message : '';
    return targetText.includes('orderId') || message.includes('orderId');
  }

  private isProviderEventUniqueConflict(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const candidate = error as { code?: unknown; meta?: { target?: unknown }; message?: unknown };
    if (candidate.code !== 'P2002') return false;
    const target = candidate.meta?.target;
    const targetText = Array.isArray(target) ? target.join(',') : typeof target === 'string' ? target : '';
    const message = typeof candidate.message === 'string' ? candidate.message : '';
    return targetText.includes('providerEventId') || message.includes('providerEventId');
  }
}
