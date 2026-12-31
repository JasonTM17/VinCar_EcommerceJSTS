import type { Prisma } from '@prisma/client';

/**
 * Shared safe order-detail contract for the seller portal and the customer
 * account. The query select is intentionally explicit: password hashes, token
 * versions, provider references/raw webhook payloads, referrer identities and
 * internal consumption markers are never loaded into the response shape.
 */

export const ORDER_DETAIL_RELATED_LIMIT = 100;
export const ORDER_DETAIL_EVENT_LIMIT = 50;

export const ORDER_DETAIL_INCLUDE = {
  user: { select: { id: true, name: true, email: true, role: true } },
  dealer: { select: { id: true, name: true, province: true, city: true, address: true, phone: true, status: true } },
  quote: {
    select: {
      id: true,
      totalVnd: true,
      config: true,
      snapshot: true,
      status: true,
      expiresAt: true,
      createdAt: true,
    },
  },
  payments: {
    select: {
      id: true,
      provider: true,
      amountVnd: true,
      status: true,
      createdAt: true,
      events: {
        select: { id: true, type: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: ORDER_DETAIL_EVENT_LIMIT,
      },
    },
    orderBy: { createdAt: 'asc' },
  },
  refunds: {
    select: { id: true, amountVnd: true, reason: true, status: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  },
  reservation: {
    select: {
      id: true,
      status: true,
      expiresAt: true,
      createdAt: true,
      vehicleUnit: {
        select: { id: true, vin: true, status: true, modelId: true, trimId: true, createdAt: true },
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
          startsAt: true,
          endsAt: true,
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
    },
  },
  tradeInRequest: {
    select: {
      id: true,
      brand: true,
      model: true,
      year: true,
      mileageKm: true,
      plate: true,
      conditionNotes: true,
      photos: true,
      status: true,
      offerVnd: true,
      offerNote: true,
      rejectionReason: true,
      createdAt: true,
      updatedAt: true,
    },
  },
} satisfies Prisma.OrderInclude;

export interface OrderDetailUser {
  id: string;
  name: string;
  email: string;
  role: string | null;
}

export interface OrderDetailDealer {
  id: string;
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
  status: string;
}

export interface OrderDetailQuote {
  id: string;
  totalVnd: string;
  status: string;
  expiresAt: string | null;
  createdAt: string | null;
  config: unknown;
  snapshot: unknown;
}

export interface OrderDetailPaymentEvent {
  id: string;
  type: string;
  createdAt: string | null;
}

export interface OrderDetailPayment {
  id: string;
  provider: string;
  amountVnd: string;
  status: string;
  createdAt: string | null;
  events: OrderDetailPaymentEvent[];
}

export interface OrderDetailRefund {
  id: string;
  amountVnd: string;
  reason: string | null;
  status: string;
  createdAt: string | null;
}

export interface OrderDetailReservation {
  id: string;
  status: string;
  expiresAt: string | null;
  createdAt: string | null;
  vehicleUnit: {
    id: string;
    vin: string | null;
    status: string;
    modelId: string;
    trimId: string | null;
    createdAt: string | null;
  } | null;
}

export interface OrderDetailCouponRedemption {
  id: string;
  discountVnd: string;
  createdAt: string | null;
  coupon: {
    id: string;
    code: string;
    name: string;
    description: string | null;
    discountType: string;
    discountValue: string;
    maxDiscountVnd: string | null;
    minOrderVnd: string;
    startsAt: string | null;
    endsAt: string | null;
    status: string;
  } | null;
}

export interface OrderDetailReferral {
  id: string;
  code: string;
  status: string;
  rewardType: string;
  rewardVnd: string;
  qualifiedAt: string | null;
  rewardedAt: string | null;
  cancelledAt: string | null;
  createdAt: string | null;
}

export interface OrderDetailTradeIn {
  id: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate: string | null;
  conditionNotes: string | null;
  photos: string[];
  status: string;
  offerVnd: string | null;
  offerNote: string | null;
  rejectionReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OrderDetailLedgerEntry {
  id: string;
  type: string;
  direction: string;
  amountVnd: string;
  note: string | null;
  createdAt: string | null;
}

export interface OrderDetailAuditRow {
  id: string;
  actorId: string | null;
  action: string;
  resource: string;
  resourceId: string | null;
  meta: unknown;
  createdAt: string | null;
}

export interface OrderDetailTotals {
  quoteTotalVnd: string;
  amountVnd: string;
  discountVnd: string;
  tradeInCreditVnd: string;
  payableVnd: string;
  depositVnd: string;
  paidVnd: string;
  refundPendingVnd: string;
  refundedVnd: string;
  outstandingDepositVnd: string;
  commissionVnd?: string;
}

export interface OrderDetailTimelineEntry {
  kind: string;
  at: string;
  status?: string;
  paymentId?: string;
  eventType?: string;
  paymentStatus?: string;
  amountVnd?: string;
  reservationId?: string;
  expiresAt?: string | null;
  refundId?: string;
  action?: string;
  resource?: string;
  resourceId?: string | null;
  [key: string]: unknown;
}

export interface OrderDetail {
  id: string;
  status: string;
  createdAt: string;
  amountVnd: string;
  discountVnd: string;
  depositVnd: string;
  tradeInCreditVnd: string;
  campaignCode: string | null;
  referralCode: string | null;
  quoteId: string;
  dealerId: string;
  userId?: string | null;
  commissionRateBps?: number;
  commissionVnd?: string;
  user: OrderDetailUser | null;
  dealer: OrderDetailDealer | null;
  quote: OrderDetailQuote | null;
  payments: OrderDetailPayment[];
  refunds: OrderDetailRefund[];
  reservation: OrderDetailReservation | null;
  couponRedemption: OrderDetailCouponRedemption | null;
  referral: OrderDetailReferral | null;
  tradeInRequest: OrderDetailTradeIn | null;
  totals: OrderDetailTotals;
  timeline: OrderDetailTimelineEntry[];
  ledgerEntries?: OrderDetailLedgerEntry[];
  auditLogs?: OrderDetailAuditRow[];
}

export interface BuildOrderDetailOptions {
  /** Staff only: adds dealer ledger rows, audit rows and platform commission. */
  includeInternal?: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

function iso(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^-?\d+$/.test(trimmed)) {
      try {
        return BigInt(trimmed);
      } catch {
        return 0n;
      }
    }
  }
  return 0n;
}

function money(value: unknown): string {
  return toBigInt(value).toString();
}

function optionalMoney(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toBigInt(value).toString();
}

function safePhotos(value: unknown): string[] {
  return asList(value)
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .slice(0, 20);
}

const PAID_PAYMENT_STATUSES = new Set(['SUCCEEDED', 'REFUND_PENDING', 'REFUNDED']);

/**
 * Maps a Prisma order (queried with ORDER_DETAIL_INCLUDE) into the safe DTO.
 * All money is bigint-safe decimal strings; no raw provider payloads or user
 * secret columns are passed through even when a mocked row carries them.
 */
export function buildOrderDetail(raw: unknown, options: BuildOrderDetailOptions = {}): OrderDetail {
  const includeInternal = options.includeInternal === true;
  const order = asRecord(raw) ?? {};

  const userRaw = asRecord(order.user);
  const user: OrderDetailUser | null = userRaw
    ? {
        id: text(userRaw.id) ?? '',
        name: text(userRaw.name) ?? '',
        email: text(userRaw.email) ?? '',
        role: text(userRaw.role),
      }
    : null;

  const dealerRaw = asRecord(order.dealer);
  const dealer: OrderDetailDealer | null = dealerRaw
    ? {
        id: text(dealerRaw.id) ?? '',
        name: text(dealerRaw.name) ?? '',
        province: text(dealerRaw.province) ?? '',
        city: text(dealerRaw.city) ?? '',
        address: text(dealerRaw.address) ?? '',
        phone: text(dealerRaw.phone) ?? '',
        status: text(dealerRaw.status) ?? '',
      }
    : null;

  const quoteRaw = asRecord(order.quote);
  const quote: OrderDetailQuote | null = quoteRaw
    ? {
        id: text(quoteRaw.id) ?? '',
        totalVnd: money(quoteRaw.totalVnd),
        status: text(quoteRaw.status) ?? '',
        expiresAt: iso(quoteRaw.expiresAt),
        createdAt: iso(quoteRaw.createdAt),
        config: quoteRaw.config ?? null,
        snapshot: quoteRaw.snapshot ?? null,
      }
    : null;

  const rawPayments = asList(order.payments).filter((item): item is Record<string, unknown> => asRecord(item) !== null);
  const payments: OrderDetailPayment[] = rawPayments.map((payment) => ({
    id: text(payment.id) ?? '',
    provider: text(payment.provider) ?? '',
    amountVnd: money(payment.amountVnd),
    status: text(payment.status) ?? '',
    createdAt: iso(payment.createdAt),
    events: asList(payment.events)
      .map((item) => asRecord(item))
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((event) => ({
        id: text(event.id) ?? '',
        type: text(event.type) ?? '',
        createdAt: iso(event.createdAt),
      })),
  }));

  const rawRefunds = asList(order.refunds).filter((item): item is Record<string, unknown> => asRecord(item) !== null);
  const refunds: OrderDetailRefund[] = rawRefunds.map((refund) => ({
    id: text(refund.id) ?? '',
    amountVnd: money(refund.amountVnd),
    reason: text(refund.reason),
    status: text(refund.status) ?? '',
    createdAt: iso(refund.createdAt),
  }));

  const reservationRaw = asRecord(order.reservation);
  const unitRaw = asRecord(reservationRaw?.vehicleUnit);
  const reservation: OrderDetailReservation | null = reservationRaw
    ? {
        id: text(reservationRaw.id) ?? '',
        status: text(reservationRaw.status) ?? '',
        expiresAt: iso(reservationRaw.expiresAt),
        createdAt: iso(reservationRaw.createdAt),
        vehicleUnit: unitRaw
          ? {
              id: text(unitRaw.id) ?? '',
              vin: text(unitRaw.vin),
              status: text(unitRaw.status) ?? '',
              modelId: text(unitRaw.modelId) ?? '',
              trimId: text(unitRaw.trimId),
              createdAt: iso(unitRaw.createdAt),
            }
          : null,
      }
    : null;

  const redemptionRaw = asRecord(order.couponRedemption);
  const couponRaw = asRecord(redemptionRaw?.coupon);
  const couponRedemption: OrderDetailCouponRedemption | null = redemptionRaw
    ? {
        id: text(redemptionRaw.id) ?? '',
        discountVnd: money(redemptionRaw.discountVnd),
        createdAt: iso(redemptionRaw.createdAt),
        coupon: couponRaw
          ? {
              id: text(couponRaw.id) ?? '',
              code: text(couponRaw.code) ?? '',
              name: text(couponRaw.name) ?? '',
              description: text(couponRaw.description),
              discountType: text(couponRaw.discountType) ?? '',
              discountValue: money(couponRaw.discountValue),
              maxDiscountVnd: optionalMoney(couponRaw.maxDiscountVnd),
              minOrderVnd: money(couponRaw.minOrderVnd),
              startsAt: iso(couponRaw.startsAt),
              endsAt: iso(couponRaw.endsAt),
              status: text(couponRaw.status) ?? '',
            }
          : null,
      }
    : null;

  const referralRaw = asRecord(order.referral);
  const referral: OrderDetailReferral | null = referralRaw
    ? {
        id: text(referralRaw.id) ?? '',
        code: text(referralRaw.code) ?? '',
        status: text(referralRaw.status) ?? '',
        rewardType: text(referralRaw.rewardType) ?? '',
        rewardVnd: money(referralRaw.rewardVnd),
        qualifiedAt: iso(referralRaw.qualifiedAt),
        rewardedAt: iso(referralRaw.rewardedAt),
        cancelledAt: iso(referralRaw.cancelledAt),
        createdAt: iso(referralRaw.createdAt),
      }
    : null;

  const tradeInRaw = asRecord(order.tradeInRequest);
  const tradeInRequest: OrderDetailTradeIn | null = tradeInRaw
    ? {
        id: text(tradeInRaw.id) ?? '',
        brand: text(tradeInRaw.brand) ?? '',
        model: text(tradeInRaw.model) ?? '',
        year: Number(tradeInRaw.year ?? 0) || 0,
        mileageKm: Number(tradeInRaw.mileageKm ?? 0) || 0,
        plate: text(tradeInRaw.plate),
        conditionNotes: text(tradeInRaw.conditionNotes),
        photos: safePhotos(tradeInRaw.photos),
        status: text(tradeInRaw.status) ?? '',
        offerVnd: optionalMoney(tradeInRaw.offerVnd),
        offerNote: text(tradeInRaw.offerNote),
        rejectionReason: text(tradeInRaw.rejectionReason),
        createdAt: iso(tradeInRaw.createdAt),
        updatedAt: iso(tradeInRaw.updatedAt),
      }
    : null;

  const amountVnd = toBigInt(order.amountVnd);
  const discountVnd = toBigInt(order.discountVnd);
  const depositVnd = toBigInt(order.depositVnd);
  const tradeInCreditVnd = toBigInt(order.tradeInCreditVnd);
  const commissionVnd = toBigInt(order.commissionVnd);
  const quoteTotalVnd =
    quoteRaw && quoteRaw.totalVnd !== null && quoteRaw.totalVnd !== undefined
      ? toBigInt(quoteRaw.totalVnd)
      : amountVnd + tradeInCreditVnd;

  const paidVnd = rawPayments.reduce(
    (sum, payment) =>
      PAID_PAYMENT_STATUSES.has(text(payment.status) ?? '') ? sum + toBigInt(payment.amountVnd) : sum,
    0n,
  );
  const refundedVnd = rawRefunds.reduce(
    (sum, refund) => (text(refund.status) === 'PROCESSED' ? sum + toBigInt(refund.amountVnd) : sum),
    0n,
  );
  const refundPendingVnd = rawRefunds.reduce(
    (sum, refund) => (text(refund.status) === 'REQUESTED' ? sum + toBigInt(refund.amountVnd) : sum),
    0n,
  );
  const outstandingDepositVnd = depositVnd > paidVnd ? depositVnd - paidVnd : 0n;

  const totals: OrderDetailTotals = {
    quoteTotalVnd: quoteTotalVnd.toString(),
    amountVnd: amountVnd.toString(),
    discountVnd: discountVnd.toString(),
    tradeInCreditVnd: tradeInCreditVnd.toString(),
    payableVnd: (amountVnd - discountVnd).toString(),
    depositVnd: depositVnd.toString(),
    paidVnd: paidVnd.toString(),
    refundPendingVnd: refundPendingVnd.toString(),
    refundedVnd: refundedVnd.toString(),
    outstandingDepositVnd: outstandingDepositVnd.toString(),
  };
  if (includeInternal) totals.commissionVnd = commissionVnd.toString();

  const timeline: OrderDetailTimelineEntry[] = [];
  const createdAt = iso(order.createdAt);
  if (createdAt) {
    timeline.push({ kind: 'ORDER_CREATED', at: createdAt, status: text(order.status) ?? '' });
  }

  if (reservationRaw) {
    const at = iso(reservationRaw.createdAt);
    if (at) {
      timeline.push({
        kind: 'RESERVATION_CREATED',
        at,
        reservationId: text(reservationRaw.id) ?? '',
        status: text(reservationRaw.status) ?? '',
        expiresAt: iso(reservationRaw.expiresAt),
      });
    }
  }

  for (const payment of rawPayments) {
    const paymentId = text(payment.id) ?? '';
    const paymentStatus = text(payment.status) ?? '';
    const amount = money(payment.amountVnd);
    const paymentCreatedAt = iso(payment.createdAt);
    if (paymentCreatedAt) {
      timeline.push({
        kind: 'PAYMENT_CREATED',
        at: paymentCreatedAt,
        paymentId,
        status: paymentStatus,
        amountVnd: amount,
      });
    }
    for (const event of asList(payment.events)) {
      const eventRecord = asRecord(event);
      if (!eventRecord) continue;
      const eventAt = iso(eventRecord.createdAt);
      if (!eventAt) continue;
      timeline.push({
        kind: 'PAYMENT_EVENT',
        at: eventAt,
        paymentId,
        eventType: text(eventRecord.type) ?? '',
        paymentStatus,
        amountVnd: amount,
      });
    }
  }

  for (const refund of rawRefunds) {
    const refundAt = iso(refund.createdAt);
    if (!refundAt) continue;
    timeline.push({
      kind: 'REFUND_CREATED',
      at: refundAt,
      refundId: text(refund.id) ?? '',
      status: text(refund.status) ?? '',
      amountVnd: money(refund.amountVnd),
    });
  }

  if (includeInternal) {
    for (const row of asList(order.auditLogs)) {
      const audit = asRecord(row);
      if (!audit) continue;
      const auditAt = iso(audit.createdAt);
      if (!auditAt) continue;
      timeline.push({
        kind: 'AUDIT',
        at: auditAt,
        action: text(audit.action) ?? '',
        resource: text(audit.resource) ?? '',
        resourceId: text(audit.resourceId),
      });
    }
  }

  const timelineWithIndex = timeline.map((entry, index) => ({ entry, index }));
  timelineWithIndex.sort((a, b) => {
    const timeA = Date.parse(a.entry.at);
    const timeB = Date.parse(b.entry.at);
    const safeA = Number.isNaN(timeA) ? Number.MAX_SAFE_INTEGER : timeA;
    const safeB = Number.isNaN(timeB) ? Number.MAX_SAFE_INTEGER : timeB;
    return safeA - safeB || a.index - b.index;
  });
  const sortedTimeline = timelineWithIndex.map(({ entry }) => entry);

  const base: OrderDetail = {
    id: text(order.id) ?? '',
    status: text(order.status) ?? '',
    createdAt: createdAt ?? '',
    amountVnd: amountVnd.toString(),
    discountVnd: discountVnd.toString(),
    depositVnd: depositVnd.toString(),
    tradeInCreditVnd: tradeInCreditVnd.toString(),
    campaignCode: text(order.campaignCode),
    referralCode: text(order.referralCode),
    quoteId: text(order.quoteId) ?? '',
    dealerId: text(order.dealerId) ?? '',
    user,
    dealer,
    quote,
    payments,
    refunds,
    reservation,
    couponRedemption,
    referral,
    tradeInRequest,
    totals,
    timeline: sortedTimeline,
  };

  if (!includeInternal) return base;

  const auditLogs: OrderDetailAuditRow[] = asList(order.auditLogs)
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((audit) => ({
      id: text(audit.id) ?? '',
      actorId: text(audit.actorId),
      action: text(audit.action) ?? '',
      resource: text(audit.resource) ?? '',
      resourceId: text(audit.resourceId),
      meta: audit.meta ?? null,
      createdAt: iso(audit.createdAt),
    }))
    .slice(0, ORDER_DETAIL_RELATED_LIMIT);

  const ledgerEntries: OrderDetailLedgerEntry[] = asList(order.ledgerEntries)
    .map((row) => asRecord(row))
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((entry) => ({
      id: text(entry.id) ?? '',
      type: text(entry.type) ?? '',
      direction: text(entry.direction) ?? '',
      amountVnd: money(entry.amountVnd),
      note: text(entry.note),
      createdAt: iso(entry.createdAt),
    }))
    .slice(0, ORDER_DETAIL_RELATED_LIMIT);

  const commissionRate = Number(order.commissionRateBps ?? 0);
  return {
    ...base,
    userId: text(order.userId),
    commissionRateBps: Number.isFinite(commissionRate) ? commissionRate : 0,
    commissionVnd: commissionVnd.toString(),
    ledgerEntries,
    auditLogs,
  };
}
