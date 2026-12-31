import { attachGrowth } from '../analytics/growth-events';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { formatVndVi } from '../notifications/notification-copy';
import { InventoryService } from '../inventory/inventory.service';
import { AuditService } from '../audit/audit.service';
import { MarketingService } from '../marketing/marketing.service';
import { SettlementService } from '../settlement/settlement.service';
import { normalizeReferralCode, ReferralService } from '../referral/referral.service';
import { resolveDealerId } from '../common/dealer-scope';
import { consumeTradeInCreditForOrder, releaseTradeInCreditForOrder, validateTradeInCreditForOrder } from '../trade-in/trade-in-credit';
import { TRADE_IN_CREDIT_APPLICATION_MODE, TRADE_IN_CREDIT_EXCESS_POLICY } from '../trade-in/trade-in.constants';
import { ORDER_DETAIL_INCLUDE, buildOrderDetail } from '../selling/order-detail';

const ADMIN_ROLES = ['ADMIN', 'DEALER_MANAGER'];

const REVIEW_MODEL_SLUG_PATTERN = /^[a-z0-9-]{1,80}$/;
const REVIEW_INVITE_BODY =
  'Cảm ơn bạn đã nhận xe. Hãy chia sẻ trải nghiệm của bạn để giúp khách hàng khác chọn xe phù hợp.';
const REVIEW_INVITE_FALLBACK_HREF = '/me?tab=reviews';
const REVIEW_INVITE_GENERIC_TITLE = 'Mời bạn đánh giá trải nghiệm nhận xe';

export type ReviewInviteHint = {
  modelSlug: string | null;
  modelName: string | null;
  trimId: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function trimmedNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Reads the immutable quote snapshot/config defensively. Legacy or malformed
 * JSON must never fail delivery (or a rolled-back transaction); anything not
 * matching the expected shape is ignored. The slug is validated here because it
 * can end up in a notification href.
 */
export function extractReviewInviteHint(snapshot: unknown, config: unknown): ReviewInviteHint {
  try {
    const snapshotRecord = asRecord(snapshot);
    const configuration = asRecord(snapshotRecord?.configuration);
    const configRecord = asRecord(config);
    const rawSlug = trimmedNonEmptyString(configuration?.modelSlug);
    return {
      modelSlug: rawSlug && REVIEW_MODEL_SLUG_PATTERN.test(rawSlug) ? rawSlug : null,
      modelName: trimmedNonEmptyString(configuration?.modelName),
      trimId: trimmedNonEmptyString(configuration?.trimId) ?? trimmedNonEmptyString(configRecord?.trimId),
    };
  } catch {
    return { modelSlug: null, modelName: null, trimId: null };
  }
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly marketing: MarketingService,
    private readonly settlement: SettlementService,
    private readonly referrals: ReferralService,
  ) {}

  async profile(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    return { id: user.id, email: user.email, name: user.name, role: user.role };
  }

  async create(
    userId: string,
    input: {
      quoteId: string;
      dealerId: string;
      idempotencyKey: string;
      couponCode?: string;
      campaignCode?: string;
      referralCode?: string;
      tradeInRequestId?: string;
    },
    session?: string,
  ) {
    const existing = await this.prisma.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { payments: true } });
    if (existing) {
      if (existing.userId !== userId) throw new BadRequestException('Idempotency key conflict');
      return existing;
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const quote = await tx.quote.findUnique({ where: { id: input.quoteId } });
      if (!quote) throw new NotFoundException('Quote not found');
      if (quote.userId !== userId) throw new BadRequestException('Quote does not belong to user');
      if (quote.expiresAt < new Date()) throw new BadRequestException('Quote expired — re-price required');
      const dealer = await tx.dealer.findUnique({ where: { id: input.dealerId } });
      if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException('Dealer unavailable');

      // Referral codes are canonicalized before persistence; existence,
      // self-referral and one-per-referee checks run atomically below.
      const referralCode = input.referralCode ? normalizeReferralCode(input.referralCode) : null;
      // Campaign codes are stored upper-cased; canonicalising here keeps the
      // order row, the CONVERTED event and coupon-attribution joins in sync
      // even when a marketer types a lowercase utm_campaign in the URL.
      const campaignCode = input.campaignCode?.trim().toUpperCase() || null;

      // Coupon discount is resolved server-side from the coupon table; the
      // client can only name a code, never an amount.
      let coupon: { id: string } | null = null;
      let discountVnd = 0n;
      if (input.couponCode) {
        const validated = await this.marketing.validateCoupon(tx, { code: input.couponCode, userId, grossAmountVnd: quote.totalVnd });
        coupon = validated.coupon;
        discountVnd = validated.discountVnd;
      }
      // The order's payable total before trade-in is the existing post-coupon
      // total. A larger credit is rejected inside validation: silently capping
      // it would turn the audited offer into a different amount of money.
      // Equality is legal and produces a zero deposit.
      const payableBeforeCreditVnd = quote.totalVnd - discountVnd;
      const tradeInCredit = input.tradeInRequestId
        ? await validateTradeInCreditForOrder(tx, {
            tradeInRequestId: input.tradeInRequestId,
            userId,
            payableBeforeCreditVnd,
          })
        : null;
      const tradeInCreditVnd = tradeInCredit?.offerVnd ?? 0n;
      // amountVnd is the quote total after trade-in credit. The coupon stays a
      // separate discount column, so the existing payable derivation
      // amountVnd - discountVnd automatically becomes the final reduced amount.
      const amountVnd = quote.totalVnd - tradeInCreditVnd;
      const netAmountVnd = amountVnd - discountVnd;
      const depositVnd = (netAmountVnd * 10n) / 100n; // 10% demo deposit on the final credit-reduced amount
      const order = await tx.order.create({
        data: {
          userId,
          quoteId: quote.id,
          dealerId: dealer.id,
          amountVnd,
          discountVnd,
          tradeInCreditVnd: tradeInCredit ? tradeInCreditVnd : null,
          tradeInRequestId: tradeInCredit?.id ?? null,
          campaignCode,
          referralCode,
          depositVnd,
          status: 'PENDING_DEPOSIT',
          idempotencyKey: input.idempotencyKey,
          payments: { create: { provider: 'mock', amountVnd: depositVnd, status: 'CREATED', providerRef: `mock_${input.idempotencyKey}` } },
        },
        include: { payments: true },
      });
      await attachGrowth(tx,session,'order_created',order.id,null,(quote.config as {trimId?:string})?.trimId ?? null);
      if (tradeInCredit) {
        // The foreign key requires the order row first. Because both writes are
        // in this transaction, losing the atomic consumption race rolls back
        // the tentative order as well; no half-consumed credit can commit.
        await consumeTradeInCreditForOrder(tx, { credit: tradeInCredit, orderId: order.id });
      }
      if (referralCode) {
        // Unlike campaign attribution, referrals carry a future reward promise:
        // invalid, self-referred, or duplicate use must fail the order transaction.
        await this.referrals.createForOrder(tx, { code: referralCode, orderId: order.id, refereeUserId: userId });
      }
      if (coupon) {
        await this.marketing.recordRedemption(tx, { couponId: coupon.id, orderId: order.id, userId, discountVnd });
      }
      if (campaignCode) {
        // Attribution is best-effort: an unknown or inactive campaign is ignored.
        await this.marketing.recordConversion(tx, campaignCode, order.id, netAmountVnd);
      }
      await this.notifications.publish(tx, 'ORDER_CREATED', {
        userId,
        orderId: order.id,
        payableVnd: netAmountVnd.toString(),
        depositVnd: depositVnd.toString(),
        dealerName: dealer.name,
        dealerAddress: dealer.address,
        dealerCity: dealer.city,
      });
      await this.audit.record(tx, {
        actorId: userId,
        action: 'ORDER_CREATED',
        resource: 'Order',
        resourceId: order.id,
        meta: {
          quoteTotalVnd: quote.totalVnd.toString(),
          couponDiscountVnd: discountVnd.toString(),
          tradeInCreditVnd: tradeInCreditVnd.toString(),
          tradeInRequestId: tradeInCredit?.id ?? null,
          payableAmountVnd: netAmountVnd.toString(),
          depositVnd: depositVnd.toString(),
        },
      });
      if (tradeInCredit) {
        await this.audit.record(tx, {
          actorId: userId,
          action: 'TRADE_IN_CREDIT_APPLIED',
          resource: 'TradeInRequest',
          resourceId: tradeInCredit.id,
          meta: {
            orderId: order.id,
            creditVnd: tradeInCreditVnd.toString(),
            quoteTotalVnd: quote.totalVnd.toString(),
            couponDiscountVnd: discountVnd.toString(),
            payableAmountVnd: netAmountVnd.toString(),
            creditApplicationMode: TRADE_IN_CREDIT_APPLICATION_MODE,
            creditExcessPolicy: TRADE_IN_CREDIT_EXCESS_POLICY,
          },
        });
      }

      // Reserve physical stock in the same transaction as the order, so a hold can
      // never exist without an order or an order without a hold decision.
      const config = quote.config as { trimId?: string } | null;
      if (config?.trimId) {
        const trim = await tx.vehicleTrim.findUnique({ where: { id: config.trimId } });
        if (trim) await this.inventory.reserveForOrder(tx, order.id, dealer.id, trim.modelId);
      }
      return order;
    }).catch(async (error: unknown) => {
      // Two concurrent requests with the same key race past the read above; the
      // unique constraint is the final guard, so translate P2002 into the
      // idempotent reply instead of surfacing a 500.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const retry = await this.prisma.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { payments: true } });
        if (retry) {
          // Same conflict semantics as the pre-check: never leak whether the
          // key exists for someone else beyond the 400 itself.
          if (retry.userId === userId) return retry;
          throw new BadRequestException('Idempotency key conflict');
        }
      }
      throw error;
    });
  }

  list(userId: string) {
    return this.prisma.order.findMany({
      where: { userId },
      include: { dealer: true, payments: true, refunds: true, quote: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Owner-scoped customer order detail. The query itself filters by both order
   * id and the authenticated user id, so a foreign or missing order returns the
   * same 404 with no ownership oracle. Internal ledger/audit/commission data is
   * excluded by the shared safe mapper.
   */
  async detail(userId: string, id: string) {
    const order = await this.prisma.order.findFirst({
      where: { id, userId },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!order) throw new NotFoundException('Order not found');
    return buildOrderDetail(order, { includeInternal: false });
  }

  /**
   * ALLOCATED -> DELIVERED staff handover. The dealer scope is resolved before
   * the mutation transaction exactly like every other `/selling/*` staff edge:
   * SELLER/DEALER_MANAGER are pinned server-side, while ADMIN must name the
   * showroom explicitly. The conditional UPDATE carries both the dealer and
   * the required source status, so a replay or concurrent transition cannot
   * write a second audit row or customer notification. Delivery deliberately
   * touches no payment or settlement rows; it claims the order and flips the
   * allocated vehicle unit to SOLD so the car leaves the active fleet.
   */
  async deliver(user: { sub: string; role: string }, id: string, dealerIdQuery?: string, note?: string) {
    const scopedDealerId = await resolveDealerId(this.prisma, user, dealerIdQuery);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const order = await tx.order.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          dealerId: true,
          status: true,
          // Immutable quote context used after the claim to resolve the
          // purchased model for the review invitation (never a client input).
          quote: { select: { config: true, snapshot: true } },
        },
      });
      if (!order) throw new NotFoundException('Order not found');
      if (order.dealerId !== scopedDealerId) throw new ForbiddenException('Order belongs to another dealer');
      if (order.status !== 'ALLOCATED') {
        throw new BadRequestException(`Only ALLOCATED orders can be delivered (current: ${order.status})`);
      }

      const claimed = await tx.order.updateMany({
        where: { id, dealerId: scopedDealerId, status: 'ALLOCATED' },
        data: { status: 'DELIVERED' },
      });
      if (claimed.count === 0) throw new BadRequestException('Order state changed; refresh and retry');

      // The physical unit leaves the active fleet at handover. Without this the
      // unit stays ALLOCATED forever and inventory keeps counting a car the
      // customer already owns (and `byStatus.SOLD` never moves).
      const reservation = await tx.inventoryReservation.findUnique({
        where: { orderId: id },
        select: { vehicleUnitId: true },
      });
      const vehicleUnitId = reservation?.vehicleUnitId ?? null;
      if (vehicleUnitId) {
        const sold = await tx.vehicleUnit.updateMany({
          where: { id: vehicleUnitId, status: 'ALLOCATED' },
          data: { status: 'SOLD' },
        });
        if (sold.count === 0) throw new BadRequestException('Vehicle unit is no longer ALLOCATED; cannot mark it sold');
      }

      const deliveryNote = note?.trim() ? note.trim() : null;
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'ORDER_DELIVERED',
        resource: 'Order',
        resourceId: id,
        meta: { orderId: id, dealerId: scopedDealerId, from: 'ALLOCATED', to: 'DELIVERED', vehicleUnitId, note: deliveryNote },
      });
      await this.notifications.notify(
        order.userId,
        'ORDER_DELIVERED',
        'Đã bàn giao xe',
        `Đơn hàng ${id} đã được bàn giao thành công.`,
        '/me?tab=orders',
        tx,
      );

      // Invite the customer to review the purchased vehicle in the same
      // transaction. The conditional claim above is the idempotency boundary:
      // only the request that actually transitioned the order reaches here, so
      // replays/concurrent calls never emit a second invitation. Parsing the
      // quote is defensive (legacy snapshots), while real DB errors propagate
      // like every other query in this transaction.
      const reviewHint = extractReviewInviteHint(order.quote?.snapshot, order.quote?.config);
      let reviewModel: { id: string; slug: string; name: string; status: string } | null = null;
      if (reviewHint.modelSlug) {
        reviewModel = await tx.vehicleModel.findUnique({
          where: { slug: reviewHint.modelSlug },
          select: { id: true, slug: true, name: true, status: true },
        });
      }
      if (!reviewModel && reviewHint.trimId) {
        const trim = await tx.vehicleTrim.findUnique({
          where: { id: reviewHint.trimId },
          select: {
            id: true,
            modelId: true,
            model: { select: { id: true, slug: true, name: true, status: true } },
          },
        });
        reviewModel = trim?.model ?? null;
      }

      // One verified review per customer per model: if a review already exists
      // (even before this invitation), skip it instead of nudging the customer.
      const existingReview = reviewModel
        ? await tx.vehicleReview.findUnique({
            where: { userId_vehicleModelId: { userId: order.userId, vehicleModelId: reviewModel.id } },
            select: { id: true },
          })
        : null;
      if (!existingReview) {
        const reviewSlug =
          reviewModel && REVIEW_MODEL_SLUG_PATTERN.test(reviewModel.slug) ? reviewModel.slug : null;
        if (reviewModel && reviewModel.status === 'PUBLISHED' && reviewSlug) {
          const modelName = trimmedNonEmptyString(reviewModel.name) ?? reviewHint.modelName ?? 'mẫu xe';
          await this.notifications.notify(
            order.userId,
            'REVIEW_INVITE',
            `Mời bạn đánh giá ${modelName}`,
            REVIEW_INVITE_BODY,
            `/vehicles/${reviewSlug}#reviews`,
            tx,
          );
        } else {
          // Unpublished or unknown model: never link a hidden/missing detail
          // page, still offer the generic review entry point.
          await this.notifications.notify(
            order.userId,
            'REVIEW_INVITE',
            REVIEW_INVITE_GENERIC_TITLE,
            REVIEW_INVITE_BODY,
            REVIEW_INVITE_FALLBACK_HREF,
            tx,
          );
        }
      }

      // Keep the seller-queue response shape identical to GET /selling/orders:
      // no customer user relation is exposed beyond the ids already owned by
      // the order row, and money stays decimal-string serialized by the API.
      return tx.order.findUniqueOrThrow({
        where: { id },
        include: {
          payments: { select: { id: true, status: true, amountVnd: true } },
          couponRedemption: { include: { coupon: { select: { id: true, code: true, name: true } } } },
          quote: { select: { id: true, totalVnd: true } },
        },
      });
    });
  }

  /**
   * Cancels an order. A paid deposit is never silently dropped: it produces a
   * REFUND_PENDING payment and a REQUESTED refund for authorized staff to approve.
   */
  async cancel(userId: string, role: string, id: string, reason?: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Lock the Order row first so concurrent webhook/mock captures and expiry
      // sweeps serialize cleanly and order.payments is always fresh.
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id }, include: { payments: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.userId !== userId && !ADMIN_ROLES.includes(role)) throw new ForbiddenException('Not your order');
      // Cancelling someone else's order is a dealer-scoped staff action: a
      // DEALER_MANAGER may only cancel orders owned by their own bound dealer,
      // resolved server-side from the user record (never the JWT). An unbound
      // manager matches no dealer, so the check fails closed.
      if (order.userId !== userId && role === 'DEALER_MANAGER') {
        const manager = await tx.user.findUnique({ where: { id: userId }, select: { dealerId: true } });
        if (!manager?.dealerId || manager.dealerId !== order.dealerId) throw new ForbiddenException('Order belongs to another dealer');
      }
      if (order.status === 'CANCELLED') throw new BadRequestException('Order already cancelled');
      if (order.status === 'DELIVERED') throw new BadRequestException('Delivered orders cannot be cancelled');

      // Atomically claim the cancellation: two concurrent cancels must not both
      // create a refund for the same paid deposit.
      const claimed = await tx.order.updateMany({ where: { id: order.id, status: order.status }, data: { status: 'CANCELLED' } });
      if (claimed.count === 0) throw new BadRequestException('Order already cancelled');

      const paid = order.payments.find((payment) => payment.status === 'SUCCEEDED');
      let refundVnd = 0n;
      if (paid) {
        const existing = await tx.refund.findFirst({ where: { orderId: order.id } });
        if (!existing) {
          try {
            const refund = await tx.refund.create({
              data: { orderId: order.id, amountVnd: paid.amountVnd, reason: reason ?? 'Customer cancellation', status: 'REQUESTED' },
            });
            refundVnd = refund.amountVnd;
          } catch (error) {
            if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
          }
        }
        await tx.payment.update({ where: { id: paid.id }, data: { status: 'REFUND_PENDING' } });
      }

      const reservation = await tx.inventoryReservation.findUnique({
        where: { orderId: order.id },
        include: { vehicleUnit: true },
      });
      let releasedUnitId: string | null = null;
      if (reservation && ['HELD', 'CONVERTED'].includes(reservation.status)) {
        await tx.inventoryReservation.update({ where: { id: reservation.id }, data: { status: 'RELEASED' } });
        if (reservation.vehicleUnit && ['RESERVED', 'ALLOCATED'].includes(reservation.vehicleUnit.status)) {
          await tx.vehicleUnit.update({ where: { id: reservation.vehicleUnit.id }, data: { status: 'IN_STOCK' } });
          releasedUnitId = reservation.vehicleUnit.id;
        }
      }

      // A cancelled order must not leave an accrued dealer balance behind.
      // No-ops when the order never reached DEPOSIT_PAID (nothing was accrued).
      await this.settlement.reverseForOrder(tx, order.id, reason ?? 'Order cancelled');

      // A cancelled referee order can never remain a payable referral promise,
      // even if payment qualification committed moments earlier.
      await this.referrals.cancelForOrder(tx, order.id, reason, userId);

      // Release the buyer's coupon capacity and the campaign conversion: a
      // cancelled order must never burn usage limits or keep inflating
      // attribution value.
      await tx.couponRedemption.deleteMany({ where: { orderId: order.id } });
      await tx.marketingEvent.deleteMany({ where: { orderId: order.id, type: 'CONVERTED' } });

      // Cancellation releases only the live consumption marker. The cancelled
      // order deliberately keeps tradeInRequestId/tradeInCreditVnd as its
      // historical money breakdown, so audit never loses the original amount.
      const tradeInCreditReleased = await releaseTradeInCreditForOrder(tx, {
        orderId: order.id,
        tradeInRequestId: order.tradeInRequestId,
      });

      const cancelled = await tx.order.update({
        where: { id: order.id },
        data: {},
        include: { payments: true, refunds: true, reservation: { include: { vehicleUnit: true } } },
      });
      // Notify the order owner (not necessarily the staff actor) in the same
      // transaction as the cancellation claim.
      await this.notifications.notify(
        order.userId,
        'ORDER_CANCELLED',
        'Đơn hàng đã hủy',
        `Đơn hàng ${order.id} đã được hủy.${refundVnd > 0n ? ` Khoản hoàn ${formatVndVi(refundVnd)} đang chờ xử lý.` : ''}`,
        '/me?tab=orders',
        tx,
      );
      await this.notifications.publishEmail(tx, 'ORDER_CANCELLED', {
        userId: order.userId,
        orderId: order.id,
        ...(refundVnd > 0n ? { refundVnd: refundVnd.toString() } : {}),
      });
      if (tradeInCreditReleased && order.tradeInRequestId) {
        await this.audit.record(tx, {
          actorId: userId,
          action: 'TRADE_IN_CREDIT_RELEASED',
          resource: 'TradeInRequest',
          resourceId: order.tradeInRequestId,
          meta: {
            orderId: order.id,
            creditVnd: order.tradeInCreditVnd?.toString() ?? null,
            reason: reason ?? null,
            source: 'order-cancel',
          },
        });
      }
      await this.audit.record(tx, {
        actorId: userId,
        action: 'ORDER_CANCELLED',
        resource: 'Order',
        resourceId: order.id,
        meta: {
          reason: reason ?? null,
          refundVnd: refundVnd.toString(),
          releasedUnitId,
          byAdmin: ADMIN_ROLES.includes(role),
          tradeInRequestId: order.tradeInRequestId ?? null,
          tradeInCreditVnd: order.tradeInCreditVnd?.toString() ?? null,
          tradeInCreditReleased,
        },
      });
      return cancelled;
    });
  }
}
