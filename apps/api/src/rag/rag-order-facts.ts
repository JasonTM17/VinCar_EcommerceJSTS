import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ORDER_ID_PATTERN } from './rag.constants';

/**
 * Bounded, PII-free order facts shared by the buyer/seller role consults and
 * the admin assistant. The select is explicit (no user relation, password
 * hashes, token versions, payment provider refs/raw webhook payloads, coupon
 * owner ids, referral user ids or trade-in photos/plates), and every nested
 * list is capped so a single consult can never load unbounded rows.
 */
export const ORDER_FACT_PAYMENT_LIMIT = 10;
export const ORDER_FACT_PAYMENT_EVENT_LIMIT = 8;
export const ORDER_FACT_REFUND_LIMIT = 5;
export const ORDER_FACT_TIMELINE_LIMIT = 25;
export const ORDER_FACT_AUDIT_LIMIT = 20;

export const ORDER_FACTS_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  amountVnd: true,
  discountVnd: true,
  depositVnd: true,
  tradeInCreditVnd: true,
  tradeInRequestId: true,
  campaignCode: true,
  referralCode: true,
  commissionRateBps: true,
  commissionVnd: true,
  dealer: { select: { name: true, province: true, city: true } },
  quote: { select: { totalVnd: true, config: true, snapshot: true } },
  payments: {
    select: {
      provider: true,
      amountVnd: true,
      status: true,
      createdAt: true,
      events: {
        select: { type: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: ORDER_FACT_PAYMENT_EVENT_LIMIT,
      },
    },
    orderBy: { createdAt: 'asc' },
    take: ORDER_FACT_PAYMENT_LIMIT,
  },
  refunds: {
    select: { status: true, amountVnd: true, reason: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
    take: ORDER_FACT_REFUND_LIMIT,
  },
  reservation: {
    select: {
      status: true,
      expiresAt: true,
      createdAt: true,
      vehicleUnit: {
        select: {
          vin: true,
          status: true,
          model: { select: { name: true } },
          trim: { select: { name: true } },
        },
      },
    },
  },
  couponRedemption: {
    select: {
      discountVnd: true,
      createdAt: true,
      coupon: { select: { code: true, name: true } },
    },
  },
  referral: {
    select: {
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
      brand: true,
      model: true,
      year: true,
      mileageKm: true,
      status: true,
      offerVnd: true,
      createdAt: true,
    },
  },
} satisfies Prisma.OrderSelect;

export type ConsultOrderPaymentFact = {
  status: string;
  amountVnd: string;
  provider: string | null;
  createdAt: string | null;
  events: Array<{ type: string; createdAt: string | null }>;
};

export type ConsultOrderRefundFact = {
  status: string;
  amountVnd: string;
  reason: string | null;
  createdAt: string | null;
};

export type ConsultOrderTimelineFact = {
  kind: string;
  at: string;
  status?: string | null;
  detail?: string | null;
  amountVnd?: string | null;
  eventType?: string | null;
};

export type ConsultOrderAuditFact = {
  action: string;
  resource: string;
  resourceId: string | null;
  createdAt: string | null;
};

export type ConsultOrderFacts = {
  orderId: string;
  /** Short display suffix; the admin path also gets the full orderId above. */
  orderCode: string;
  status: string;
  createdAt: string;
  dealer: { name: string; province: string | null; city: string | null };
  vehicle: {
    modelName: string;
    modelSlug: string | null;
    trimName: string | null;
    colorName: string | null;
  };
  amounts: {
    quoteTotalVnd: string | null;
    amountVnd: string;
    discountVnd: string;
    depositVnd: string;
    tradeInCreditVnd: string | null;
    payableVnd: string;
    paidVnd: string;
    refundPendingVnd: string;
    refundedVnd: string;
    outstandingDepositVnd: string;
  };
  campaignCode: string | null;
  coupon: { code: string; name: string | null; discountVnd: string } | null;
  referral: {
    code: string;
    status: string;
    rewardType: string | null;
    rewardVnd: string;
    qualifiedAt: string | null;
    rewardedAt: string | null;
    cancelledAt: string | null;
    createdAt: string | null;
  } | null;
  tradeIn: {
    brand: string | null;
    model: string | null;
    year: number | null;
    mileageKm: number | null;
    status: string | null;
    offerVnd: string | null;
    creditVnd: string | null;
    createdAt: string | null;
  } | null;
  payments: ConsultOrderPaymentFact[];
  refunds: ConsultOrderRefundFact[];
  reservation: {
    status: string;
    expiresAt: string | null;
    createdAt: string | null;
    vin: string | null;
    unitStatus: string | null;
    modelName: string | null;
    trimName: string | null;
  } | null;
  timeline: ConsultOrderTimelineFact[];
  auditLogs?: ConsultOrderAuditFact[];
  commissionVnd?: string;
};

export type LoadOrderFactsScope = {
  orderId: string;
  /** Buyer scope: the query itself requires both id and userId. */
  userId?: string;
  /** Seller scope: the query itself requires both id and dealerId. */
  dealerId?: string;
  /** Admin-only additions (commission + bounded audit rows). */
  includeInternal?: boolean;
};

/** Validates the optional orderId selector; DTO validates the HTTP boundary too. */
export function normalizeOrderId(raw: string | null | undefined): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string' || !ORDER_ID_PATTERN.test(raw)) {
    throw new BadRequestException('orderId không hợp lệ.');
  }
  return raw;
}

export async function loadConsultOrderFacts(
  prisma: PrismaService,
  scope: LoadOrderFactsScope,
): Promise<ConsultOrderFacts | null> {
  const where: Prisma.OrderWhereInput = { id: scope.orderId };
  if (scope.userId) where.userId = scope.userId;
  if (scope.dealerId) where.dealerId = scope.dealerId;

  const row = await prisma.order.findFirst({
    where,
    select: ORDER_FACTS_SELECT as Prisma.OrderSelect,
  });
  if (!row) return null;

  const rawRow = row as unknown;
  const initialVehicle = extractVehicleFields(rawRow);
  const [resolvedVehicle, auditRows] = await Promise.all([
    resolveVehicleFields(prisma, initialVehicle),
    scope.includeInternal ? loadOrderAuditRows(prisma, rawRow) : Promise.resolve([]),
  ]);
  return buildConsultOrderFacts(rawRow, resolvedVehicle, auditRows, {
    includeInternal: scope.includeInternal === true,
  });
}

type VehicleFields = {
  modelName: string | null;
  modelSlug: string | null;
  trimName: string | null;
  colorName: string | null;
  unitModelName: string | null;
  unitTrimName: string | null;
  trimId: string | null;
  colorId: string | null;
};

function extractVehicleFields(raw: unknown): VehicleFields {
  const order = asRecord(raw) ?? {};
  const quote = asRecord(order.quote);
  const snapshot = asRecord(quote?.snapshot);
  const configuration = asRecord(snapshot?.configuration);
  const config = asRecord(quote?.config);
  const reservation = asRecord(order.reservation);
  const unit = asRecord(reservation?.vehicleUnit);
  const unitModel = asRecord(unit?.model);
  const unitTrim = asRecord(unit?.trim);
  return {
    modelName: text(configuration?.modelName, 120),
    modelSlug: text(configuration?.modelSlug, 80),
    trimName: text(configuration?.trimName, 120),
    colorName: text(configuration?.colorName, 120),
    unitModelName: text(unitModel?.name, 120),
    unitTrimName: text(unitTrim?.name, 120),
    trimId: text(configuration?.trimId, 80) ?? text(config?.trimId, 80),
    colorId: text(configuration?.colorId, 80) ?? text(config?.colorId, 80),
  };
}

async function resolveVehicleFields(prisma: PrismaService, fields: VehicleFields): Promise<VehicleFields> {
  const resolved: VehicleFields = { ...fields };
  const needsTrim = fields.trimId && (!fields.modelName || !fields.trimName || !fields.modelSlug);
  const needsColor = fields.colorId && !fields.colorName;
  if (!needsTrim && !needsColor) return resolved;

  try {
    const [trimResult, colorResult] = await Promise.allSettled([
      needsTrim && fields.trimId && prisma.vehicleTrim
        ? prisma.vehicleTrim.findUnique({
            where: { id: fields.trimId },
            select: { name: true, model: { select: { name: true, slug: true } } },
          })
        : Promise.resolve(null),
      needsColor && fields.colorId && prisma.exteriorColor
        ? prisma.exteriorColor.findUnique({
            where: { id: fields.colorId },
            select: { name: true },
          })
        : Promise.resolve(null),
    ]);
    if (trimResult.status === 'fulfilled' && trimResult.value) {
      const trim = trimResult.value as unknown as Record<string, unknown>;
      const model = asRecord(trim.model);
      resolved.trimName = resolved.trimName ?? text(trim.name, 120);
      resolved.modelName = resolved.modelName ?? text(model?.name, 120);
      resolved.modelSlug = resolved.modelSlug ?? text(model?.slug, 80);
    }
    if (colorResult.status === 'fulfilled' && colorResult.value) {
      const color = colorResult.value as unknown as Record<string, unknown>;
      resolved.colorName = resolved.colorName ?? text(color.name, 120);
    }
  } catch {
    // Vehicle metadata enrichment is optional; keep whatever the snapshot gave us.
  }
  return resolved;
}

async function loadOrderAuditRows(prisma: PrismaService, rawOrder: unknown): Promise<unknown[]> {
  const order = asRecord(rawOrder) ?? {};
  const orderId = text(order.id, 80);
  const tradeInRequestId = text(order.tradeInRequestId, 80);
  if (!orderId) return [];
  const or: Prisma.AuditLogWhereInput[] = [{ resource: 'Order', resourceId: orderId }];
  if (tradeInRequestId) or.push({ resource: 'TradeInRequest', resourceId: tradeInRequestId });
  try {
    return await prisma.auditLog.findMany({
      where: { OR: or },
      select: { action: true, resource: true, resourceId: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: ORDER_FACT_AUDIT_LIMIT,
    });
  } catch {
    // Audit rows enrich the admin answer; their absence never fails the consult.
    return [];
  }
}

export function buildConsultOrderFacts(
  raw: unknown,
  vehicle: VehicleFields,
  auditRows: readonly unknown[],
  options: { includeInternal?: boolean } = {},
): ConsultOrderFacts {
  const order = asRecord(raw) ?? {};
  const orderId = text(order.id, 80) ?? '';
  const status = text(order.status, 40) ?? '';
  const createdAt = iso(order.createdAt);
  const dealerRaw = asRecord(order.dealer);
  const quote = asRecord(order.quote);

  const amountVnd = toBigInt(order.amountVnd);
  const discountVnd = toBigInt(order.discountVnd);
  const depositVnd = toBigInt(order.depositVnd);
  const tradeInCreditRaw =
    order.tradeInCreditVnd === null || order.tradeInCreditVnd === undefined ? null : toBigInt(order.tradeInCreditVnd);
  const quoteTotalRaw =
    quote?.totalVnd === null || quote?.totalVnd === undefined
      ? null
      : toBigInt(quote.totalVnd);

  const rawPayments = asList(order.payments)
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .slice(0, ORDER_FACT_PAYMENT_LIMIT);
  const payments: ConsultOrderPaymentFact[] = rawPayments.map((payment) => ({
    status: text(payment.status, 40) ?? '',
    amountVnd: money(payment.amountVnd),
    provider: text(payment.provider, 40),
    createdAt: iso(payment.createdAt),
    events: asList(payment.events)
      .map(asRecord)
      .filter((row): row is Record<string, unknown> => row !== null)
      .slice(0, ORDER_FACT_PAYMENT_EVENT_LIMIT)
      .map((event) => ({
        type: text(event.type, 80) ?? '',
        createdAt: iso(event.createdAt),
      })),
  }));
  const rawRefunds = asList(order.refunds)
    .map(asRecord)
    .filter((row): row is Record<string, unknown> => row !== null)
    .slice(0, ORDER_FACT_REFUND_LIMIT);
  const refunds: ConsultOrderRefundFact[] = rawRefunds.map((refund) => ({
    status: text(refund.status, 40) ?? '',
    amountVnd: money(refund.amountVnd),
    reason: text(refund.reason, 240),
    createdAt: iso(refund.createdAt),
  }));

  const paidVnd = payments.reduce(
    (sum, payment) => (PAID_PAYMENT_STATUSES.has(payment.status) ? sum + BigIntSafe(payment.amountVnd) : sum),
    0n,
  );
  const refundedVnd = refunds.reduce(
    (sum, refund) => (refund.status === 'PROCESSED' ? sum + BigIntSafe(refund.amountVnd) : sum),
    0n,
  );
  const refundPendingVnd = refunds.reduce(
    (sum, refund) => (refund.status === 'REQUESTED' ? sum + BigIntSafe(refund.amountVnd) : sum),
    0n,
  );
  const payableVnd = amountVnd - discountVnd;
  const outstandingDepositVnd = depositVnd > paidVnd ? depositVnd - paidVnd : 0n;

  const redemption = asRecord(order.couponRedemption);
  const coupon = asRecord(redemption?.coupon);
  const couponCode = text(coupon?.code, 80);
  const couponFact = redemption && couponCode
    ? {
        code: couponCode,
        name: text(coupon?.name, 120),
        discountVnd: money(redemption.discountVnd),
      }
    : null;

  const referralRaw = asRecord(order.referral);
  const referralCode = text(referralRaw?.code, 80) ?? text(order.referralCode, 80);
  const referral = referralCode
    ? {
        code: referralCode,
        status: text(referralRaw?.status, 40) ?? 'PENDING',
        rewardType: text(referralRaw?.rewardType, 40),
        rewardVnd: referralRaw ? money(referralRaw.rewardVnd) : '0',
        qualifiedAt: iso(referralRaw?.qualifiedAt),
        rewardedAt: iso(referralRaw?.rewardedAt),
        cancelledAt: iso(referralRaw?.cancelledAt),
        createdAt: iso(referralRaw?.createdAt),
      }
    : null;

  const tradeInRaw = asRecord(order.tradeInRequest);
  const tradeIn = tradeInRaw || tradeInCreditRaw !== null
    ? {
        brand: text(tradeInRaw?.brand, 80),
        model: text(tradeInRaw?.model, 80),
        year: num(tradeInRaw?.year),
        mileageKm: num(tradeInRaw?.mileageKm),
        status: text(tradeInRaw?.status, 40),
        offerVnd: tradeInRaw?.offerVnd === null || tradeInRaw?.offerVnd === undefined ? null : money(tradeInRaw.offerVnd),
        creditVnd: tradeInCreditRaw === null ? null : tradeInCreditRaw.toString(),
        createdAt: iso(tradeInRaw?.createdAt),
      }
    : null;

  const reservationRaw = asRecord(order.reservation);
  const unitRaw = asRecord(reservationRaw?.vehicleUnit);
  const reservation = reservationRaw
    ? {
        status: text(reservationRaw.status, 40) ?? '',
        expiresAt: iso(reservationRaw.expiresAt),
        createdAt: iso(reservationRaw.createdAt),
        vin: text(unitRaw?.vin, 64),
        unitStatus: text(unitRaw?.status, 40),
        modelName: vehicle.unitModelName,
        trimName: vehicle.unitTrimName,
      }
    : null;

  const timeline = buildOrderTimeline({
    createdAt,
    status,
    coupon: couponFact,
    couponCreatedAt: iso(redemption?.createdAt),
    referral,
    tradeIn,
    reservation,
    payments,
    refunds,
    auditRows: options.includeInternal ? auditRows : [],
  });

  const facts: ConsultOrderFacts = {
    orderId,
    orderCode: shortOrderCode(orderId) ?? orderId,
    status,
    createdAt: createdAt ?? '',
    dealer: {
      name: text(dealerRaw?.name, 120) ?? 'Showroom',
      province: text(dealerRaw?.province, 80),
      city: text(dealerRaw?.city, 80),
    },
    vehicle: {
      modelName: vehicle.unitModelName ?? vehicle.modelName ?? 'Xe điện Lạc Việt',
      modelSlug: vehicle.modelSlug,
      trimName: vehicle.unitTrimName ?? vehicle.trimName,
      colorName: vehicle.colorName,
    },
    amounts: {
      quoteTotalVnd: quoteTotalRaw === null ? null : quoteTotalRaw.toString(),
      amountVnd: amountVnd.toString(),
      discountVnd: discountVnd.toString(),
      depositVnd: depositVnd.toString(),
      tradeInCreditVnd: tradeInCreditRaw === null ? null : tradeInCreditRaw.toString(),
      payableVnd: payableVnd.toString(),
      paidVnd: paidVnd.toString(),
      refundPendingVnd: refundPendingVnd.toString(),
      refundedVnd: refundedVnd.toString(),
      outstandingDepositVnd: outstandingDepositVnd.toString(),
    },
    campaignCode: text(order.campaignCode, 80),
    coupon: couponFact,
    referral,
    tradeIn,
    payments,
    refunds,
    reservation,
    timeline,
  };
  if (options.includeInternal) {
    const auditLogs: ConsultOrderAuditFact[] = auditRows
      .map(asRecord)
      .filter((row): row is Record<string, unknown> => row !== null)
      .slice(0, ORDER_FACT_AUDIT_LIMIT)
      .map((audit) => ({
        action: text(audit.action, 80) ?? '',
        resource: text(audit.resource, 80) ?? '',
        resourceId: text(audit.resourceId, 80),
        createdAt: iso(audit.createdAt),
      }));
    facts.auditLogs = auditLogs;
    facts.commissionVnd = toBigInt(order.commissionVnd).toString();
  }
  return facts;
}

const PAID_PAYMENT_STATUSES = new Set(['SUCCEEDED', 'REFUND_PENDING', 'REFUNDED']);

function buildOrderTimeline(input: {
  createdAt: string | null;
  status: string;
  coupon: { code: string; discountVnd: string } | null;
  couponCreatedAt: string | null;
  referral: ConsultOrderFacts['referral'];
  tradeIn: ConsultOrderFacts['tradeIn'];
  reservation: ConsultOrderFacts['reservation'];
  payments: readonly ConsultOrderPaymentFact[];
  refunds: readonly ConsultOrderRefundFact[];
  auditRows: readonly unknown[];
}): ConsultOrderTimelineFact[] {
  const entries: Array<{ entry: ConsultOrderTimelineFact; index: number }> = [];
  const push = (entry: ConsultOrderTimelineFact) => entries.push({ entry, index: entries.length });

  if (input.createdAt) {
    push({ kind: 'ORDER_CREATED', at: input.createdAt, status: input.status });
  }
  if (input.coupon && input.couponCreatedAt) {
    push({
      kind: 'COUPON_REDEEMED',
      at: input.couponCreatedAt,
      detail: input.coupon.code,
      amountVnd: input.coupon.discountVnd,
    });
  }
  if (input.referral && input.referral.createdAt) {
    push({
      kind: 'REFERRAL',
      at: input.referral.createdAt,
      status: input.referral.status,
      detail: input.referral.code,
      amountVnd: input.referral.rewardVnd,
    });
  }
  if (input.tradeIn && input.tradeIn.createdAt) {
    const label = [input.tradeIn.brand, input.tradeIn.model, input.tradeIn.year ? String(input.tradeIn.year) : null]
      .filter((part): part is string => !!part)
      .join(' ');
    push({
      kind: 'TRADE_IN',
      at: input.tradeIn.createdAt,
      status: input.tradeIn.status,
      detail: label || null,
      amountVnd: input.tradeIn.creditVnd,
    });
  }
  if (input.reservation && input.reservation.createdAt) {
    push({
      kind: 'RESERVATION_CREATED',
      at: input.reservation.createdAt,
      status: input.reservation.status,
      detail: input.reservation.vin,
    });
  }
  for (const payment of input.payments) {
    if (payment.createdAt) {
      push({
        kind: 'PAYMENT_CREATED',
        at: payment.createdAt,
        status: payment.status,
        detail: payment.provider,
        amountVnd: payment.amountVnd,
      });
    }
    for (const event of payment.events) {
      if (!event.createdAt) continue;
      push({
        kind: 'PAYMENT_EVENT',
        at: event.createdAt,
        eventType: event.type,
        status: payment.status,
        amountVnd: payment.amountVnd,
      });
    }
  }
  for (const refund of input.refunds) {
    if (!refund.createdAt) continue;
    push({
      kind: 'REFUND_CREATED',
      at: refund.createdAt,
      status: refund.status,
      detail: refund.reason,
      amountVnd: refund.amountVnd,
    });
  }
  for (const rawAudit of input.auditRows) {
    const audit = asRecord(rawAudit);
    if (!audit) continue;
    const at = iso(audit.createdAt);
    if (!at) continue;
    push({
      kind: 'AUDIT',
      at,
      detail: `${text(audit.action, 80) ?? ''} ${text(audit.resource, 80) ?? ''}`.trim() || null,
    });
  }

  entries.sort((left, right) => {
    const leftTime = Date.parse(left.entry.at);
    const rightTime = Date.parse(right.entry.at);
    const safeLeft = Number.isNaN(leftTime) ? Number.MAX_SAFE_INTEGER : leftTime;
    const safeRight = Number.isNaN(rightTime) ? Number.MAX_SAFE_INTEGER : rightTime;
    return safeLeft - safeRight || left.index - right.index;
  });
  const sorted = entries.map(({ entry }) => entry);
  return sorted.length > ORDER_FACT_TIMELINE_LIMIT
    ? sorted.slice(sorted.length - ORDER_FACT_TIMELINE_LIMIT)
    : sorted;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown, maxLength: number): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed.slice(0, maxLength) : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, maxLength);
  return null;
}

function iso(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

function num(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    try {
      return BigInt(value.trim());
    } catch {
      return 0n;
    }
  }
  return 0n;
}

function money(value: unknown): string {
  return toBigInt(value).toString();
}

function BigIntSafe(value: string): bigint {
  return toBigInt(value);
}

/** Short display suffix of an order id; mirrors the role-consult convention. */
export function shortOrderCode(id: unknown): string | undefined {
  if (typeof id !== 'string' || id.length === 0) return undefined;
  return id.slice(-6).toUpperCase();
}
