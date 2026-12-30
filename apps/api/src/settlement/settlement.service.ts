import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { buildPageMeta } from '../common/query';
import { PrismaService } from '../prisma/prisma.service';
import type { AdjustLedgerDto, CreateCommissionRuleDto, CreatePayoutDto } from './dto';

export interface CommissionResult {
  commissionRateBps: number;
  commissionVnd: bigint;
  dealerEarningVnd: bigint;
}

export interface RevenueReport {
  from: string;
  to: string;
  gmvVnd: string;
  netRevenueVnd: string;
  couponDiscountVnd: string;
  depositsCollectedVnd: string;
  refundsVnd: string;
  commissionAccruedVnd: string;
  /** Dealer-side ledger flow in the window: accrual credits minus reversals. */
  dealerEarningsAccruedVnd: string;
  paidOutVnd: string;
  byMonth: Array<{ month: string; orders: number; gmvVnd: string; netRevenueVnd: string; commissionVnd: string }>;
  byDealer: Array<{ dealerId: string; dealerName: string; orders: number; gmvVnd: string; commissionVnd: string; balanceVnd: string }>;
}

/**
 * One row of the byMonth raw aggregation. `orders` is cast to int4 in SQL and
 * the sums to bigint, because COUNT is int8 and SUM(bigint) is numeric in
 * Postgres — the casts make Prisma deserialize them as number/BigInt.
 */
interface MonthAggregateRow {
  month: string;
  orders: number;
  gmvVnd: bigint;
  netRevenueVnd: bigint;
  commissionVnd: bigint;
}

/** reviewedBy must never leak passwordHash, so it is always an explicit select. */
const PAYOUT_INCLUDE = {
  dealer: { select: { id: true, name: true } },
  reviewedBy: { select: { id: true, name: true, email: true } },
} satisfies Prisma.PayoutInclude;

const DEALER_INCLUDE = { select: { id: true, name: true } } as const;

/**
 * Same instant `months` earlier, clamped so the day-of-month never overflows
 * (31 Mar minus one month is 28/29 Feb, NOT 3 Mar — setMonth alone rolls over).
 * Works in UTC like every other date boundary in this service.
 */
function monthsBefore(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  const daysInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, daysInMonth));
  return d;
}

export function accrualLedgerMarker(orderId: string): string {
  return `ACCRUAL:${orderId}`;
}

export function reversalLedgerMarker(orderId: string): string {
  return `REVERSAL:${orderId}`;
}

export function payoutLedgerMarker(payoutId: string): string {
  return `PAYOUT:${payoutId}`;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

@Injectable()
export class SettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Commerce-economics core — called by OrdersService/PaymentsService inside
  // their own $transaction, hence every method takes a TransactionClient.
  // ---------------------------------------------------------------------------

  /**
   * Most specific ACTIVE CommissionRule wins:
   * dealer+category (3) > dealer+ALL (2) > global+category (1) > global+ALL (0).
   * Ties within a level resolve to the most recently created rule. No rule => 0.
   */
  async resolveRateBps(tx: Prisma.TransactionClient, dealerId: string, category: string): Promise<number> {
    const rules = await tx.commissionRule.findMany({
      where: {
        status: 'ACTIVE',
        category: { in: [category, 'ALL'] },
        // dealerId is nullable: null means a global rule. The generated filter
        // type does not accept null inside `in`, so the null match is explicit.
        OR: [{ dealerId }, { dealerId: null }],
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    let bestRate = 0;
    let bestScore = -1;
    for (const rule of rules) {
      const score = (rule.dealerId === dealerId ? 2 : 0) + (rule.category === category ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestRate = rule.rateBps;
      }
    }
    return bestRate;
  }

  /**
   * Accrues the platform commission for a realized order and credits the
   * dealer's ledger with the remainder. Idempotent: the COMMISSION_ACCRUAL
   * ledger entry is the marker — a replayed call returns the stored snapshot
   * without writing anything.
   */
  async accrueForOrder(
    tx: Prisma.TransactionClient,
    input: { orderId: string; dealerId: string; netAmountVnd: bigint },
  ): Promise<CommissionResult> {
    const marker = accrualLedgerMarker(input.orderId);
    const existing = await tx.ledgerEntry.findFirst({
      where: { OR: [{ marker }, { type: 'COMMISSION_ACCRUAL', orderId: input.orderId }] },
    });
    if (existing) {
      const order = await tx.order.findUnique({ where: { id: input.orderId } });
      return {
        commissionRateBps: order?.commissionRateBps ?? 0,
        commissionVnd: order?.commissionVnd ?? 0n,
        dealerEarningVnd: existing.amountVnd,
      };
    }

    const order = await tx.order.findUnique({ where: { id: input.orderId }, include: { quote: true } });
    if (!order) throw new NotFoundException('Order not found');

    // Category resolution: order -> quote.config (Json) -> trim -> model.category.
    const config = order.quote.config as { trimId?: string } | null;
    let category = 'ALL';
    if (config?.trimId) {
      const trim = await tx.vehicleTrim.findUnique({ where: { id: config.trimId }, include: { model: true } });
      if (trim) category = trim.model.category;
    }

    const commissionRateBps = await this.resolveRateBps(tx, input.dealerId, category);
    // BigInt division truncates toward zero: the sub-dong remainder stays with
    // the dealer and the platform absorbs it. Never use floats for money.
    const commissionVnd = (input.netAmountVnd * BigInt(commissionRateBps)) / 10_000n;
    const dealerEarningVnd = input.netAmountVnd - commissionVnd;

    await tx.order.update({ where: { id: input.orderId }, data: { commissionRateBps, commissionVnd } });
    try {
      await tx.ledgerEntry.create({
        data: {
          dealerId: input.dealerId,
          orderId: input.orderId,
          type: 'COMMISSION_ACCRUAL',
          direction: 'CREDIT',
          amountVnd: dealerEarningVnd,
          marker,
          note: `Commission accrual for order ${input.orderId}`,
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const concurrent = await tx.ledgerEntry.findFirst({ where: { marker } });
      const latestOrder = await tx.order.findUnique({ where: { id: input.orderId } });
      return {
        commissionRateBps: latestOrder?.commissionRateBps ?? commissionRateBps,
        commissionVnd: latestOrder?.commissionVnd ?? commissionVnd,
        dealerEarningVnd: concurrent?.amountVnd ?? dealerEarningVnd,
      };
    }

    return { commissionRateBps, commissionVnd, dealerEarningVnd };
  }

  /**
   * Reverses a previous commission accrual with a DEBIT adjustment of the exact
   * same amount. Idempotent via the unique `REVERSAL:<orderId>` DB marker — a
   * manual ADJUSTMENT whose free-text note matches cannot suppress a real reversal.
   */
  async reverseForOrder(tx: Prisma.TransactionClient, orderId: string, note?: string): Promise<void> {
    void note;
    const accrual = await tx.ledgerEntry.findFirst({
      where: { OR: [{ marker: accrualLedgerMarker(orderId) }, { type: 'COMMISSION_ACCRUAL', orderId }] },
    });
    if (!accrual) return;
    // Serialize with payPayout, which validates the available balance under the
    // same Dealer row lock. Without it a reversal can commit right after a
    // payout read the balance, paying out cash that was just reversed.
    await this.lockDealer(tx, accrual.dealerId);
    const marker = reversalLedgerMarker(orderId);
    const alreadyReversed = await tx.ledgerEntry.findFirst({ where: { marker } });
    if (alreadyReversed) return;
    try {
      await tx.ledgerEntry.create({
        data: {
          dealerId: accrual.dealerId,
          orderId,
          type: 'ADJUSTMENT',
          direction: 'DEBIT',
          amountVnd: accrual.amountVnd,
          marker,
          note: `Reversal for order ${orderId}`,
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
    }
  }

  /** Current ledger balance: sum(CREDIT) - sum(DEBIT). */
  async dealerBalance(dealerId: string): Promise<bigint> {
    // PrismaService is a full PrismaClient, so it satisfies TransactionClient.
    return this.balanceOf(this.prisma, dealerId);
  }

  private async balanceOf(db: Prisma.TransactionClient, dealerId: string): Promise<bigint> {
    const groups = await db.ledgerEntry.groupBy({ by: ['direction'], where: { dealerId }, _sum: { amountVnd: true } });
    const credit = groups.find((group) => group.direction === 'CREDIT')?._sum.amountVnd ?? 0n;
    const debit = groups.find((group) => group.direction === 'DEBIT')?._sum.amountVnd ?? 0n;
    return credit - debit;
  }

  /**
   * Net earnings a dealer actually accrued inside the payout period: ledger
   * credits minus debits, excluding PAYOUT rows (a payout debit settles an
   * accrual, it is not an earning). A period with a clawback can be negative.
   */
  private async periodEarningsOf(
    tx: Prisma.TransactionClient,
    dealerId: string,
    from: Date,
    to: Date,
  ): Promise<bigint> {
    const groups = await tx.ledgerEntry.groupBy({
      by: ['direction'],
      where: { dealerId, type: { not: 'PAYOUT' }, createdAt: { gte: from, lt: to } },
      _sum: { amountVnd: true },
    });
    const credit = groups.find((group) => group.direction === 'CREDIT')?._sum.amountVnd ?? 0n;
    const debit = groups.find((group) => group.direction === 'DEBIT')?._sum.amountVnd ?? 0n;
    return credit - debit;
  }

  /**
   * Earnings already settled by a PAID payout whose window overlaps the
   * requested period. PENDING/APPROVED payouts are not counted here because
   * `availableBalanceOf` already reserves them; counting both would subtract
   * the same money twice.
   */
  private async paidPayoutsInPeriod(
    tx: Prisma.TransactionClient,
    dealerId: string,
    from: Date,
    to: Date,
  ): Promise<bigint> {
    const paid = await tx.payout.aggregate({
      where: { dealerId, status: 'PAID', periodStart: { lt: to }, periodEnd: { gt: from } },
      _sum: { amountVnd: true },
    });
    return paid._sum.amountVnd ?? 0n;
  }

  /**
   * Balance still available to a dealer after subtracting payouts that are
   * already PENDING or APPROVED. `excludePayoutId` leaves the payout being
   * approved/paid out of the reserved sum, because that payout's own money is
   * exactly what is being validated.
   */
  private async availableBalanceOf(
    tx: Prisma.TransactionClient,
    dealerId: string,
    excludePayoutId?: string,
  ): Promise<bigint> {
    const balance = await this.balanceOf(tx, dealerId);
    // Server-side SUM over every PENDING/APPROVED payout — a row-capped page
    // would undercount the reservation and overpay the dealer.
    const reserved = await tx.payout.aggregate({
      where: { dealerId, status: { in: ['PENDING', 'APPROVED'] }, ...(excludePayoutId ? { id: { not: excludePayoutId } } : {}) },
      _sum: { amountVnd: true },
    });
    return balance - (reserved._sum.amountVnd ?? 0n);
  }

  /**
   * Serializes every payout mutation for one dealer. Two concurrent creates,
   * approves or pays otherwise race past each other's read of the ledger and
   * can both pass validation for the same money.
   */
  private async lockDealer(tx: Prisma.TransactionClient, dealerId: string): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "Dealer" WHERE "id" = ${dealerId} FOR UPDATE`;
  }

  // ---------------------------------------------------------------------------
  // Admin reporting
  // ---------------------------------------------------------------------------

  /**
   * Platform revenue over a bounded window (max 24 months, default last 12).
   * Every money figure is aggregated server-side (SUM/GROUP BY in Postgres),
   * so the report is exact no matter how many rows the window contains — a
   * row-capped read would silently truncate the totals.
   */
  async revenue(query: { from?: string; to?: string }): Promise<RevenueReport> {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : monthsBefore(to, 12);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new BadRequestException('from/to must be valid ISO dates');
    if (from > to) throw new BadRequestException('from must be before to');
    const clampedFrom = from < monthsBefore(to, 24) ? monthsBefore(to, 24) : from;

    const orderWhere: Prisma.OrderWhereInput = { createdAt: { gte: clampedFrom, lt: to }, status: { not: 'CANCELLED' } };
    const [orderTotals, dealerGroups, paymentTotals, refundTotals, ledgerFlow, monthRows] = await Promise.all([
      this.prisma.order.aggregate({
        where: orderWhere,
        _sum: { amountVnd: true, discountVnd: true, commissionVnd: true },
      }),
      // GMV-descending top 50 straight from the GROUP BY — the ordering and
      // the cap are enforced by the query, not by an in-memory sort of a
      // truncated row slice.
      this.prisma.order.groupBy({
        by: ['dealerId'],
        where: orderWhere,
        _sum: { amountVnd: true, commissionVnd: true },
        _count: { _all: true },
        orderBy: { _sum: { amountVnd: 'desc' } },
        take: 50,
      }),
      this.prisma.payment.aggregate({
        where: { status: 'SUCCEEDED', createdAt: { gte: clampedFrom, lt: to } },
        _sum: { amountVnd: true },
      }),
      // PROCESSED only: money actually returned to buyers (see stats.service).
      this.prisma.refund.aggregate({
        where: { status: 'PROCESSED', createdAt: { gte: clampedFrom, lt: to } },
        _sum: { amountVnd: true },
      }),
      this.prisma.ledgerEntry.groupBy({
        by: ['type', 'direction'],
        where: { createdAt: { gte: clampedFrom, lt: to } },
        _sum: { amountVnd: true },
      }),
      // byMonth cannot be expressed in the Prisma query API. date_trunc does
      // the month bucketing in Postgres over the stored UTC timestamps, which
      // matches the old createdAt.toISOString().slice(0, 7) keys exactly.
      this.prisma.$queryRaw<MonthAggregateRow[]>`
        SELECT
          to_char(date_trunc('month', "createdAt"), 'YYYY-MM') AS month,
          COUNT(*)::int AS orders,
          SUM("amountVnd")::bigint AS "gmvVnd",
          SUM("amountVnd" - "discountVnd")::bigint AS "netRevenueVnd",
          SUM("commissionVnd")::bigint AS "commissionVnd"
        FROM "Order"
        WHERE "createdAt" >= ${clampedFrom} AND "createdAt" < ${to} AND "status" <> 'CANCELLED'
        GROUP BY 1
        ORDER BY 1 ASC
      `,
    ]);

    const gmvVnd = orderTotals._sum.amountVnd ?? 0n;
    const couponDiscountVnd = orderTotals._sum.discountVnd ?? 0n;
    // Platform commission must come from the order snapshots (netted: the
    // window's orders are already non-CANCELLED), never from the ledger —
    // a COMMISSION_ACCRUAL row stores the DEALER's earning (net - commission),
    // so summing it here would report dealer income as platform income.
    const commissionAccruedVnd = orderTotals._sum.commissionVnd ?? 0n;
    const depositsCollectedVnd = paymentTotals._sum.amountVnd ?? 0n;
    const refundsVnd = refundTotals._sum.amountVnd ?? 0n;

    // The dealer-side ledger flow in the window: accruals minus cancellation
    // reversals, and the money actually paid out.
    let dealerEarningsAccruedVnd = 0n;
    let paidOutVnd = 0n;
    for (const entry of ledgerFlow) {
      const amountVnd = entry._sum.amountVnd ?? 0n;
      if (entry.type === 'COMMISSION_ACCRUAL' || entry.type === 'ADJUSTMENT') {
        dealerEarningsAccruedVnd += entry.direction === 'CREDIT' ? amountVnd : -amountVnd;
      }
      if (entry.type === 'PAYOUT' && entry.direction === 'DEBIT') {
        paidOutVnd += amountVnd;
      }
    }

    const dealerIds = dealerGroups.map((group) => group.dealerId);
    const dealers = dealerIds.length
      ? await this.prisma.dealer.findMany({ where: { id: { in: dealerIds } }, select: { id: true, name: true } })
      : [];
    const dealerNames = new Map(dealers.map((dealer) => [dealer.id, dealer.name]));
    // Current ledger balance per dealer (not window-scoped), bounded to the
    // top-50 dealer list so the report can never fan out unboundedly.
    const balanceGroups = dealerIds.length
      ? await this.prisma.ledgerEntry.groupBy({
          by: ['dealerId', 'direction'],
          _sum: { amountVnd: true },
          where: { dealerId: { in: dealerIds } },
        })
      : [];

    return {
      from: clampedFrom.toISOString(),
      to: to.toISOString(),
      gmvVnd: gmvVnd.toString(),
      netRevenueVnd: (gmvVnd - couponDiscountVnd).toString(),
      couponDiscountVnd: couponDiscountVnd.toString(),
      depositsCollectedVnd: depositsCollectedVnd.toString(),
      refundsVnd: refundsVnd.toString(),
      commissionAccruedVnd: commissionAccruedVnd.toString(),
      dealerEarningsAccruedVnd: dealerEarningsAccruedVnd.toString(),
      paidOutVnd: paidOutVnd.toString(),
      byMonth: monthRows.map((row) => ({
        month: row.month,
        orders: row.orders,
        gmvVnd: row.gmvVnd.toString(),
        netRevenueVnd: row.netRevenueVnd.toString(),
        commissionVnd: row.commissionVnd.toString(),
      })),
      byDealer: dealerGroups.map((group) => {
        const credit = balanceGroups.find((balance) => balance.dealerId === group.dealerId && balance.direction === 'CREDIT')?._sum.amountVnd ?? 0n;
        const debit = balanceGroups.find((balance) => balance.dealerId === group.dealerId && balance.direction === 'DEBIT')?._sum.amountVnd ?? 0n;
        return {
          dealerId: group.dealerId,
          dealerName: dealerNames.get(group.dealerId) ?? '',
          orders: group._count._all,
          gmvVnd: (group._sum.amountVnd ?? 0n).toString(),
          commissionVnd: (group._sum.commissionVnd ?? 0n).toString(),
          balanceVnd: (credit - debit).toString(),
        };
      }),
    };
  }

  // ---------------------------------------------------------------------------
  // Commission rules
  // ---------------------------------------------------------------------------

  listCommissionRules() {
    return this.prisma.commissionRule.findMany({
      include: { dealer: DEALER_INCLUDE },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async createCommissionRule(dto: CreateCommissionRuleDto, actorId?: string) {
    if (dto.dealerId) {
      const dealer = await this.prisma.dealer.findUnique({ where: { id: dto.dealerId } });
      if (!dealer) throw new BadRequestException('Dealer not found');
    }
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const rule = await tx.commissionRule.create({
        data: {
          dealerId: dto.dealerId ?? null,
          category: dto.category ?? 'ALL',
          rateBps: dto.rateBps,
          status: 'ACTIVE',
        },
        include: { dealer: DEALER_INCLUDE },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'COMMISSION_RULE_CREATED',
        resource: 'CommissionRule',
        resourceId: rule.id,
        meta: { dealerId: rule.dealerId, category: rule.category, rateBps: rule.rateBps, status: rule.status },
      });
      return rule;
    });
  }

  async setCommissionRuleStatus(id: string, status: string, actorId?: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const claimed = await tx.commissionRule.updateMany({ where: { id }, data: { status } });
      if (claimed.count === 0) throw new NotFoundException('Commission rule not found');
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'COMMISSION_RULE_STATUS_UPDATED',
        resource: 'CommissionRule',
        resourceId: id,
        meta: { status },
      });
      return tx.commissionRule.findUnique({ where: { id }, include: { dealer: DEALER_INCLUDE } });
    });
  }

  // ---------------------------------------------------------------------------
  // Payouts
  // ---------------------------------------------------------------------------

  listPayouts(status?: string) {
    return this.prisma.payout.findMany({
      where: status ? { status } : {},
      include: PAYOUT_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /**
   * Creates a PENDING payout for the dealer's currently available balance:
   * ledger balance minus payouts already PENDING or APPROVED. The dealer row
   * lock serializes concurrent creates, so two payouts can never reserve the
   * same money.
   */
  async createPayout(dto: CreatePayoutDto, actorId?: string) {
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (periodStart > periodEnd) throw new BadRequestException('periodStart must be before periodEnd');

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const dealer = await tx.dealer.findUnique({ where: { id: dto.dealerId } });
      if (!dealer) throw new NotFoundException('Dealer not found');
      await this.lockDealer(tx, dto.dealerId);

      // The declared period has to describe real earnings: a payout labelled
      // "01/2026" must not settle money accrued in another month. Payouts
      // already PAID for an overlapping window are subtracted too, otherwise a
      // second payout could re-charge earnings that were settled once — their
      // PAYOUT debit left the ledger balance but stays inside the same window.
      const periodEarningsVnd = await this.periodEarningsOf(tx, dto.dealerId, periodStart, periodEnd);
      const periodCommittedVnd = await this.paidPayoutsInPeriod(tx, dto.dealerId, periodStart, periodEnd);
      const periodRemainingVnd = periodEarningsVnd - periodCommittedVnd;
      if (periodRemainingVnd <= 0n) {
        throw new BadRequestException(
          'PAYOUT_PERIOD_NO_EARNINGS: Kỳ chi trả đã chọn không còn phát sinh ghi có ròng nào chưa chi trả cho đại lý (đã có payout PAID trong kỳ). Chọn lại kỳ có hoa hồng chưa tất toán.',
        );
      }

      const availableVnd = await this.availableBalanceOf(tx, dto.dealerId);
      if (availableVnd <= 0n) throw new BadRequestException('No balance available for payout');
      const amountVnd = availableVnd < periodRemainingVnd ? availableVnd : periodRemainingVnd;

      const payout = await tx.payout.create({
        data: {
          dealerId: dto.dealerId,
          periodStart,
          periodEnd,
          amountVnd,
          status: 'PENDING',
          note: dto.note,
        },
        include: PAYOUT_INCLUDE,
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'PAYOUT_CREATED',
        resource: 'Payout',
        resourceId: payout.id,
        meta: {
          dealerId: payout.dealerId,
          amountVnd: payout.amountVnd.toString(),
          periodEarningsVnd: periodEarningsVnd.toString(),
          periodCommittedVnd: periodCommittedVnd.toString(),
          periodRemainingVnd: periodRemainingVnd.toString(),
          availableVnd: availableVnd.toString(),
          periodStart: periodStart.toISOString(),
          periodEnd: periodEnd.toISOString(),
        },
      });
      return {
        ...payout,
        periodEarningsVnd: periodEarningsVnd.toString(),
        periodCommittedVnd: periodCommittedVnd.toString(),
        periodRemainingVnd: periodRemainingVnd.toString(),
        availableVnd: availableVnd.toString(),
      };
    });
  }

  /**
   * PENDING -> APPROVED only; a concurrent second approve loses the claim.
   * The amount is re-validated against the live balance so an approval can
   * never green-light money that was reversed after the payout was created.
   */
  async approvePayout(adminId: string, id: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const payout = await tx.payout.findUnique({ where: { id } });
      if (!payout) throw new BadRequestException('Payout not found');
      await this.lockDealer(tx, payout.dealerId);

      const available = await this.availableBalanceOf(tx, payout.dealerId, payout.id);
      if (payout.amountVnd > available) {
        throw new BadRequestException(`Payout exceeds available balance (${payout.amountVnd.toString()} > ${available.toString()}) — reject it and create a smaller payout`);
      }

      const claimed = await tx.payout.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'APPROVED', reviewedById: adminId, reviewedAt: new Date() },
      });
      if (claimed.count === 0) throw new BadRequestException('Payout is not PENDING');
      await this.audit.record(tx, {
        actorId: adminId,
        action: 'PAYOUT_APPROVED',
        resource: 'Payout',
        resourceId: id,
        meta: { dealerId: payout.dealerId, amountVnd: payout.amountVnd.toString() },
      });
      return tx.payout.findUnique({ where: { id }, include: PAYOUT_INCLUDE });
    });
  }

  /**
   * APPROVED -> PAID only. The status flip and the DEBIT ledger entry are one
   * atomic unit: a PAID payout always has exactly one debit, and the unique
   * payoutId on the ledger entry makes accidental double-writes impossible.
   * The available balance is re-validated at pay time — the ledger may have
   * changed since approval (e.g. an order cancellation reversal), and a payout
   * must never pay out money the dealer no longer has.
   */
  async payPayout(adminId: string, id: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const payout = await tx.payout.findUnique({ where: { id } });
      if (!payout) throw new BadRequestException('Payout not found');
      await this.lockDealer(tx, payout.dealerId);

      const available = await this.availableBalanceOf(tx, payout.dealerId, payout.id);
      if (payout.amountVnd > available) {
        throw new BadRequestException(`Payout exceeds available balance (${payout.amountVnd.toString()} > ${available.toString()}) — reject it and create a smaller payout`);
      }

      const claimed = await tx.payout.updateMany({
        where: { id, status: 'APPROVED' },
        data: { status: 'PAID', reviewedById: adminId, reviewedAt: new Date() },
      });
      if (claimed.count === 0) throw new BadRequestException('Payout is not APPROVED');

      await tx.ledgerEntry.create({
        data: {
          dealerId: payout.dealerId,
          type: 'PAYOUT',
          direction: 'DEBIT',
          amountVnd: payout.amountVnd,
          marker: payoutLedgerMarker(payout.id),
          payoutId: payout.id,
          note: `Payout ${payout.id}`,
        },
      });
      await this.audit.record(tx, {
        actorId: adminId,
        action: 'PAYOUT_PAID',
        resource: 'Payout',
        resourceId: id,
        meta: { dealerId: payout.dealerId, amountVnd: payout.amountVnd.toString() },
      });
      return tx.payout.findUnique({ where: { id }, include: PAYOUT_INCLUDE });
    });
  }

  /** PENDING or APPROVED -> REJECTED. A rejected payout never touches the ledger. */
  async rejectPayout(adminId: string, id: string, note?: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const payout = await tx.payout.findUnique({ where: { id } });
      const claimed = await tx.payout.updateMany({
        where: { id, status: { in: ['PENDING', 'APPROVED'] } },
        data: {
          status: 'REJECTED',
          reviewedById: adminId,
          reviewedAt: new Date(),
          ...(note !== undefined ? { note } : {}),
        },
      });
      if (claimed.count === 0) throw new BadRequestException('Payout cannot be rejected');
      await this.audit.record(tx, {
        actorId: adminId,
        action: 'PAYOUT_REJECTED',
        resource: 'Payout',
        resourceId: id,
        meta: { dealerId: payout?.dealerId ?? null, note: note ?? null },
      });
      return tx.payout.findUnique({ where: { id }, include: PAYOUT_INCLUDE });
    });
  }

  // ---------------------------------------------------------------------------
  // Ledger
  // ---------------------------------------------------------------------------

  /** Admin-only manual correction, e.g. goodwill credit or chargeback. */
  async adjustLedger(dto: AdjustLedgerDto, actorId?: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Same Dealer lock payPayout takes: a credit landing while a payout
      // validates the available balance must not be reserved twice.
      await this.lockDealer(tx, dto.dealerId);
      const dealer = await tx.dealer.findUnique({ where: { id: dto.dealerId } });
      if (!dealer) throw new NotFoundException('Dealer not found');
      const entry = await tx.ledgerEntry.create({
        data: {
          dealerId: dto.dealerId,
          type: 'ADJUSTMENT',
          direction: dto.direction,
          amountVnd: BigInt(dto.amountVnd),
          note: dto.note,
        },
        include: { dealer: DEALER_INCLUDE },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'LEDGER_ADJUSTED',
        resource: 'LedgerEntry',
        resourceId: entry.id,
        meta: { dealerId: dto.dealerId, direction: dto.direction, amountVnd: dto.amountVnd, note: dto.note ?? null },
      });
      return entry;
    });
  }

  /**
   * Ledger queue, read as a page. `meta.total` is the whole ledger for the
   * filter, not the page length: `take: 200` used to be presented as the entire
   * ledger, so every older posting — the audit trail behind a dealer's balance —
   * was unreachable from any screen.
   *
   * `orderBy` carries `id` as a tiebreaker because `createdAt` alone is not a
   * total order: two postings in the same millisecond could swap places between
   * pages, which for money rows means showing one entry twice and skipping
   * another.
   */
  async listLedger(dealerId?: string, page = 1, limit = 50) {
    const where = dealerId ? { dealerId } : {};
    const [total, data] = await Promise.all([
      this.prisma.ledgerEntry.count({ where }),
      this.prisma.ledgerEntry.findMany({
        where,
        include: { dealer: DEALER_INCLUDE },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { data, meta: buildPageMeta(page, limit, total) };
  }
}
