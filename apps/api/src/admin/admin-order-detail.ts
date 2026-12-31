import { Prisma } from '@prisma/client';

/** Order ids are CUIDs or seeded slugs; reject whitespace, separators and unbounded values. */
export const ADMIN_ORDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

export const ORDER_DETAIL_LEDGER_LIMIT = 50;
export const ORDER_DETAIL_AUDIT_LIMIT = 50;
export const ORDER_DETAIL_TIMELINE_LIMIT = 200;

const TRADE_IN_SELECT = {
  id: true,
  brand: true,
  model: true,
  year: true,
  mileageKm: true,
  plate: true,
  conditionNotes: true,
  status: true,
  offerVnd: true,
  offerNote: true,
  rejectionReason: true,
  appliedOrderId: true,
  appliedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TradeInRequestSelect;

export const ORDER_DETAIL_INCLUDE = Prisma.validator<Prisma.OrderInclude>()({
  user: { select: { id: true, email: true, name: true, role: true, createdAt: true } },
  dealer: { select: { id: true, name: true, province: true, city: true, address: true, phone: true, status: true } },
  quote: {
    select: { id: true, config: true, snapshot: true, totalVnd: true, expiresAt: true, status: true, createdAt: true },
  },
  payments: {
    select: {
      id: true,
      provider: true,
      amountVnd: true,
      status: true,
      providerRef: true,
      createdAt: true,
      // Event `raw` is an arbitrary provider payload; the drawer only needs the
      // normalized event trail.
      events: {
        select: { id: true, type: true, providerEventId: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ORDER_DETAIL_LEDGER_LIMIT,
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: ORDER_DETAIL_LEDGER_LIMIT,
  },
  refunds: {
    select: { id: true, amountVnd: true, reason: true, status: true, createdAt: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: ORDER_DETAIL_LEDGER_LIMIT,
  },
  reservation: {
    select: {
      id: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      vehicleUnitId: true,
      vehicleUnit: {
        select: {
          id: true,
          status: true,
          vin: true,
          modelId: true,
          trimId: true,
          createdAt: true,
          model: { select: { id: true, name: true, slug: true } },
          trim: { select: { id: true, name: true, basePriceVnd: true } },
        },
      },
    },
  },
  couponRedemption: {
    select: {
      id: true,
      discountVnd: true,
      createdAt: true,
      coupon: {
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          discountType: true,
          discountValue: true,
          maxDiscountVnd: true,
          minOrderVnd: true,
          status: true,
        },
      },
    },
  },
  referral: {
    select: {
      id: true,
      code: true,
      status: true,
      rewardType: true,
      rewardVnd: true,
      qualifiedAt: true,
      rewardedAt: true,
      cancelledAt: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  tradeInRequest: { select: TRADE_IN_SELECT },
  appliedTradeInRequest: { select: TRADE_IN_SELECT },
});

export const ORDER_DETAIL_LEDGER_SELECT = Prisma.validator<Prisma.LedgerEntrySelect>()({
  id: true,
  dealerId: true,
  orderId: true,
  type: true,
  direction: true,
  amountVnd: true,
  marker: true,
  note: true,
  payoutId: true,
  createdAt: true,
});

export const ORDER_DETAIL_AUDIT_SELECT = Prisma.validator<Prisma.AuditLogSelect>()({
  id: true,
  actorId: true,
  action: true,
  resource: true,
  resourceId: true,
  meta: true,
  createdAt: true,
});

export type AdminOrderDetailOrder = Prisma.OrderGetPayload<{ include: typeof ORDER_DETAIL_INCLUDE }>;
export type AdminOrderDetailLedgerEntry = Prisma.LedgerEntryGetPayload<{
  select: typeof ORDER_DETAIL_LEDGER_SELECT;
}>;
export type AdminOrderDetailAuditLog = Prisma.AuditLogGetPayload<{ select: typeof ORDER_DETAIL_AUDIT_SELECT }>;

const PAYMENT_EVENT_LABELS: Record<string, string> = {
  'payment.succeeded': 'Thanh toán thành công',
  'payment.failed': 'Thanh toán thất bại',
};

const REFUND_LABELS: Record<string, string> = {
  REQUESTED: 'Yêu cầu hoàn tiền',
  PROCESSED: 'Hoàn tiền đã xử lý',
  REJECTED: 'Hoàn tiền bị từ chối',
};

const RESERVATION_LABELS: Record<string, string> = {
  HELD: 'Giữ chỗ xe',
  RELEASED: 'Giải phóng giữ chỗ',
  CONVERTED: 'Chuyển giữ chỗ thành phân bổ',
};

const AUDIT_LABELS: Record<string, string> = {
  ORDER_CREATED: 'Đơn hàng được tạo',
  PAYMENT_SUCCEEDED: 'Thanh toán thành công',
  REFUND_REQUESTED: 'Yêu cầu hoàn tiền',
  REFUND_PROCESSED: 'Hoàn tiền đã xử lý',
  REFUND_REJECTED: 'Hoàn tiền bị từ chối',
  ORDER_CANCELLED: 'Đơn hàng đã hủy',
  ORDER_DELIVERED: 'Đã bàn giao xe',
  TRADE_IN_CREDIT_APPLIED: 'Áp dụng giá trị thu cũ đổi mới',
  TRADE_IN_CREDIT_RELEASED: 'Hoàn giá trị thu cũ đổi mới',
};

function vnd(value: bigint | null | undefined): string | null {
  return value === null || value === undefined ? null : value.toString();
}

function vndRequired(value: bigint | null | undefined): string {
  return (value ?? 0n).toString();
}

type TimelineDraft = {
  atMs: number;
  seq: number;
  kind: 'ORDER' | 'PAYMENT' | 'PAYMENT_EVENT' | 'REFUND' | 'RESERVATION' | 'AUDIT';
  type: string;
  label: string;
  data: Record<string, unknown>;
};

function addTimeline(
  drafts: TimelineDraft[],
  seq: { value: number },
  at: Date | null | undefined,
  kind: TimelineDraft['kind'],
  type: string,
  label: string,
  data: Record<string, unknown>,
) {
  if (!at || Number.isNaN(at.getTime())) return;
  drafts.push({ atMs: at.getTime(), seq: seq.value++, kind, type, label, data });
}

/**
 * Pure mapper for the admin order drawer: every BigInt money column becomes a
 * decimal string, customer/dealer/quote fields are allowlisted (never the full
 * User relation), and missing optional relations collapse to null/[] so legacy
 * rows never break the detail view.
 */
export function buildAdminOrderDetail(
  order: AdminOrderDetailOrder,
  ledgerRows: AdminOrderDetailLedgerEntry[],
  auditRows: AdminOrderDetailAuditLog[],
) {
  const payments = order.payments ?? [];
  const refunds = order.refunds ?? [];

  const netPayableVnd = (order.amountVnd ?? 0n) - (order.discountVnd ?? 0n);
  const paidTotalVnd = payments
    .filter((payment) => payment.status === 'SUCCEEDED')
    .reduce((sum, payment) => sum + (payment.amountVnd ?? 0n), 0n);
  const refundedTotalVnd = refunds
    .filter((refund) => refund.status === 'PROCESSED')
    .reduce((sum, refund) => sum + (refund.amountVnd ?? 0n), 0n);
  const remainingVnd = netPayableVnd > paidTotalVnd ? netPayableVnd - paidTotalVnd : 0n;

  const mappedPayments = payments.map((payment) => ({
    id: payment.id,
    provider: payment.provider,
    amountVnd: vndRequired(payment.amountVnd),
    status: payment.status,
    providerRef: payment.providerRef ?? null,
    createdAt: payment.createdAt,
    events: (payment.events ?? []).map((event) => ({
      id: event.id,
      type: event.type,
      providerEventId: event.providerEventId,
      createdAt: event.createdAt,
    })),
  }));

  const mappedRefunds = refunds.map((refund) => ({
    id: refund.id,
    amountVnd: vndRequired(refund.amountVnd),
    reason: refund.reason ?? null,
    status: refund.status,
    createdAt: refund.createdAt,
  }));

  const reservation = order.reservation;
  const unit = reservation?.vehicleUnit;
  const mappedReservation = reservation
    ? {
        id: reservation.id,
        status: reservation.status,
        expiresAt: reservation.expiresAt,
        createdAt: reservation.createdAt,
        vehicleUnitId: reservation.vehicleUnitId ?? null,
        vehicleUnit: unit
          ? {
              id: unit.id,
              status: unit.status,
              vin: unit.vin ?? null,
              modelId: unit.modelId,
              trimId: unit.trimId ?? null,
              createdAt: unit.createdAt,
              model: unit.model ? { id: unit.model.id, name: unit.model.name, slug: unit.model.slug } : null,
              trim: unit.trim
                ? { id: unit.trim.id, name: unit.trim.name, basePriceVnd: vndRequired(unit.trim.basePriceVnd) }
                : null,
            }
          : null,
      }
    : null;

  const redemption = order.couponRedemption;
  const coupon = redemption?.coupon;
  const mappedCouponRedemption = redemption
    ? {
        id: redemption.id,
        discountVnd: vndRequired(redemption.discountVnd),
        createdAt: redemption.createdAt,
        coupon: coupon
          ? {
              id: coupon.id,
              code: coupon.code,
              name: coupon.name,
              description: coupon.description ?? null,
              discountType: coupon.discountType,
              discountValue: vndRequired(coupon.discountValue),
              maxDiscountVnd: vnd(coupon.maxDiscountVnd),
              minOrderVnd: vndRequired(coupon.minOrderVnd),
              status: coupon.status,
            }
          : null,
      }
    : null;

  const referral = order.referral;
  const mappedReferral = referral
    ? {
        id: referral.id,
        code: referral.code,
        status: referral.status,
        rewardType: referral.rewardType,
        rewardVnd: vndRequired(referral.rewardVnd),
        qualifiedAt: referral.qualifiedAt ?? null,
        rewardedAt: referral.rewardedAt ?? null,
        cancelledAt: referral.cancelledAt ?? null,
        createdAt: referral.createdAt,
        updatedAt: referral.updatedAt,
      }
    : null;

  const mapTradeIn = (tradeIn: AdminOrderDetailOrder['tradeInRequest']) =>
    tradeIn
      ? {
          id: tradeIn.id,
          brand: tradeIn.brand,
          model: tradeIn.model,
          year: tradeIn.year,
          mileageKm: tradeIn.mileageKm,
          plate: tradeIn.plate ?? null,
          conditionNotes: tradeIn.conditionNotes ?? null,
          status: tradeIn.status,
          offerVnd: vnd(tradeIn.offerVnd),
          offerNote: tradeIn.offerNote ?? null,
          rejectionReason: tradeIn.rejectionReason ?? null,
          appliedOrderId: tradeIn.appliedOrderId ?? null,
          appliedAt: tradeIn.appliedAt ?? null,
          createdAt: tradeIn.createdAt,
          updatedAt: tradeIn.updatedAt,
        }
      : null;

  const mappedLedgerEntries = (ledgerRows ?? []).map((entry) => ({
    id: entry.id,
    dealerId: entry.dealerId,
    orderId: entry.orderId ?? null,
    type: entry.type,
    direction: entry.direction,
    amountVnd: vndRequired(entry.amountVnd),
    marker: entry.marker ?? null,
    note: entry.note ?? null,
    payoutId: entry.payoutId ?? null,
    createdAt: entry.createdAt,
  }));

  const mappedAuditLogs = (auditRows ?? []).map((row) => ({
    id: row.id,
    actorId: row.actorId ?? null,
    action: row.action,
    resource: row.resource,
    resourceId: row.resourceId ?? null,
    meta: row.meta ?? null,
    createdAt: row.createdAt,
  }));

  const timelineDrafts: TimelineDraft[] = [];
  const seq = { value: 0 };
  addTimeline(timelineDrafts, seq, order.createdAt, 'ORDER', 'ORDER_CREATED', 'Đơn hàng được tạo', {
    orderId: order.id,
    status: order.status,
  });
  for (const payment of mappedPayments) {
    addTimeline(timelineDrafts, seq, payment.createdAt, 'PAYMENT', 'PAYMENT_CREATED', 'Khởi tạo thanh toán', {
      paymentId: payment.id,
      provider: payment.provider,
      amountVnd: payment.amountVnd,
      status: payment.status,
    });
    for (const event of payment.events) {
      addTimeline(
        timelineDrafts,
        seq,
        event.createdAt,
        'PAYMENT_EVENT',
        event.type,
        PAYMENT_EVENT_LABELS[event.type] ?? event.type,
        { paymentId: payment.id, eventId: event.id, providerEventId: event.providerEventId, type: event.type },
      );
    }
  }
  for (const refund of mappedRefunds) {
    addTimeline(
      timelineDrafts,
      seq,
      refund.createdAt,
      'REFUND',
      `REFUND_${refund.status}`,
      REFUND_LABELS[refund.status] ?? `Hoàn tiền: ${refund.status}`,
      { refundId: refund.id, amountVnd: refund.amountVnd, status: refund.status, reason: refund.reason },
    );
  }
  if (mappedReservation) {
    addTimeline(
      timelineDrafts,
      seq,
      mappedReservation.createdAt,
      'RESERVATION',
      `RESERVATION_${mappedReservation.status}`,
      RESERVATION_LABELS[mappedReservation.status] ?? `Giữ chỗ: ${mappedReservation.status}`,
      {
        reservationId: mappedReservation.id,
        status: mappedReservation.status,
        vehicleUnitId: mappedReservation.vehicleUnitId,
      },
    );
  }
  for (const audit of mappedAuditLogs) {
    addTimeline(timelineDrafts, seq, audit.createdAt, 'AUDIT', audit.action, AUDIT_LABELS[audit.action] ?? audit.action, {
      auditLogId: audit.id,
      actorId: audit.actorId,
      resource: audit.resource,
      resourceId: audit.resourceId,
      meta: audit.meta,
    });
  }

  timelineDrafts.sort((left, right) => left.atMs - right.atMs || left.seq - right.seq);
  const boundedTimeline =
    timelineDrafts.length > ORDER_DETAIL_TIMELINE_LIMIT
      ? timelineDrafts.slice(-ORDER_DETAIL_TIMELINE_LIMIT)
      : timelineDrafts;
  const timeline = boundedTimeline.map((entry) => ({
    at: new Date(entry.atMs).toISOString(),
    kind: entry.kind,
    type: entry.type,
    label: entry.label,
    data: entry.data,
  }));

  const user = order.user;
  const dealer = order.dealer;
  const quote = order.quote;

  return {
    id: order.id,
    status: order.status,
    userId: order.userId,
    quoteId: order.quoteId,
    dealerId: order.dealerId,
    amountVnd: vndRequired(order.amountVnd),
    discountVnd: vndRequired(order.discountVnd),
    tradeInCreditVnd: vnd(order.tradeInCreditVnd),
    depositVnd: vndRequired(order.depositVnd),
    campaignCode: order.campaignCode ?? null,
    referralCode: order.referralCode ?? null,
    commissionRateBps: order.commissionRateBps ?? 0,
    commissionVnd: vndRequired(order.commissionVnd),
    tradeInRequestId: order.tradeInRequestId ?? null,
    createdAt: order.createdAt,
    user: user
      ? { id: user.id, email: user.email, name: user.name, role: user.role, createdAt: user.createdAt }
      : null,
    dealer: dealer
      ? {
          id: dealer.id,
          name: dealer.name,
          province: dealer.province,
          city: dealer.city,
          address: dealer.address,
          phone: dealer.phone,
          status: dealer.status,
        }
      : null,
    quote: quote
      ? {
          id: quote.id,
          config: quote.config,
          snapshot: quote.snapshot,
          totalVnd: vndRequired(quote.totalVnd),
          expiresAt: quote.expiresAt,
          status: quote.status,
          createdAt: quote.createdAt,
        }
      : null,
    payments: mappedPayments,
    refunds: mappedRefunds,
    reservation: mappedReservation,
    couponRedemption: mappedCouponRedemption,
    referral: mappedReferral,
    tradeInRequest: mapTradeIn(order.tradeInRequest),
    appliedTradeInRequest: mapTradeIn(order.appliedTradeInRequest),
    summary: {
      netPayableVnd: netPayableVnd.toString(),
      paidTotalVnd: paidTotalVnd.toString(),
      refundedTotalVnd: refundedTotalVnd.toString(),
      remainingVnd: remainingVnd.toString(),
    },
    ledgerEntries: mappedLedgerEntries,
    auditLogs: mappedAuditLogs,
    timeline,
  };
}
