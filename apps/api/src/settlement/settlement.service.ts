import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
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

/** reviewedBy must never leak passwordHash, so it is always an explicit select. */
const PAYOUT_INCLUDE = {
  dealer: { select: { id: true, name: true } },
  reviewedBy: { select: { id: true, name: true, email: true } },
} satisfies Prisma.PayoutInclude;

const DEALER_INCLUDE = { select: { id: true, name: true } } as const;

function monthsBefore(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() - months);
  return d;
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
    const existing = await tx.ledgerEntry.findFirst({ where: { type: 'COMMISSION_ACCRUAL', orderId: input.orderId } });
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
    await tx.ledgerEntry.create({
      data: {
        dealerId: input.dealerId,
        orderId: input.orderId,
        type: 'COMMISSION_ACCRUAL',
        direction: 'CREDIT',
        amountVnd: dealerEarningVnd,
        note: `Commission accrual for order ${input.orderId}`,
      },
    });

    return { commissionRateBps, commissionVnd, dealerEarningVnd };
  }

  /**
   * Reverses a previous commission accrual with a DEBIT adjustment of the exact
   * same amount. Idempotent via the canonical 'Reversal for order <orderId>'
   * note; `note` is caller context only and is not persisted, so the marker the
   * idempotency probe matches can never drift.
   */
  async reverseForOrder(tx: Prisma.TransactionClient, orderId: string, note?: string): Promise<void> {
    void note;
    const accrual = await tx.ledgerEntry.findFirst({ where: { type: 'COMMISSION_ACCRUAL', orderId } });
    if (!accrual) return;
    const reversalNote = `Reversal for order ${orderId}`;
    const alreadyReversed = await tx.ledgerEntry.findFirst({ where: { type: 'ADJUSTMENT', orderId, note: reversalNote } });
    if (alreadyReversed) return;
    await tx.ledgerEntry.create({
      data: {
        dealerId: accrual.dealerId,
        orderId,
        type: 'ADJUSTMENT',
        direction: 'DEBIT',
        amountVnd: accrual.amountVnd,
        note: reversalNote,
      },
    });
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
    const reserved = await tx.payout.findMany({
      where: { dealerId, status: { in: ['PENDING', 'APPROVED'] }, ...(excludePayoutId ? { id: { not: excludePayoutId } } : {}) },
      select: { amountVnd: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return balance - reserved.reduce((sum, payout) => sum + payout.amountVnd, 0n);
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
   * Aggregates run over bounded findMany queries (take 10_000, like
   * analytics.exportOrders) rather than unbounded table scans.
   */
  async revenue(query: { from?: string; to?: string }): Promise<RevenueReport> {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : monthsBefore(to, 12);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new BadRequestException('from/to must be valid ISO dates');
    if (from > to) throw new BadRequestException('from must be before to');
    const clampedFrom = from < monthsBefore(to, 24) ? monthsBefore(to, 24) : from;

    const [orders, payments, refunds, ledger] = await Promise.all([
      this.prisma.order.findMany({
        where: { createdAt: { gte: clampedFrom, lte: to }, status: { not: 'CANCELLED' } },
        include: { dealer: DEALER_INCLUDE },
        orderBy: { createdAt: 'asc' },
        take: 10_000,
      }),
      this.prisma.payment.findMany({
        where: { status: 'SUCCEEDED', createdAt: { gte: clampedFrom, lte: to } },
        select: { amountVnd: true },
        take: 10_000,
      }),
      this.prisma.refund.findMany({
        where: { createdAt: { gte: clampedFrom, lte: to } },
        select: { amountVnd: true },
        take: 10_000,
      }),
      this.prisma.ledgerEntry.findMany({
        where: { createdAt: { gte: clampedFrom, lte: to } },
        select: { type: true, direction: true, amountVnd: true },
        take: 10_000,
      }),
    ]);

    let gmvVnd = 0n;
    let couponDiscountVnd = 0n;
    const byMonth = new Map<string, { orders: number; gmvVnd: bigint; netRevenueVnd: bigint; commissionVnd: bigint }>();
    const byDealer = new Map<string, { dealerName: string; orders: number; gmvVnd: bigint; commissionVnd: bigint }>();

    for (const order of orders) {
      gmvVnd += order.amountVnd;
      couponDiscountVnd += order.discountVnd;
      const net = order.amountVnd - order.discountVnd;

      const month = order.createdAt.toISOString().slice(0, 7);
      const monthRow = byMonth.get(month) ?? { orders: 0, gmvVnd: 0n, netRevenueVnd: 0n, commissionVnd: 0n };
      monthRow.orders += 1;
      monthRow.gmvVnd += order.amountVnd;
      monthRow.netRevenueVnd += net;
      monthRow.commissionVnd += order.commissionVnd;
      byMonth.set(month, monthRow);

      const dealerRow = byDealer.get(order.dealerId) ?? { dealerName: order.dealer.name, orders: 0, gmvVnd: 0n, commissionVnd: 0n };
      dealerRow.orders += 1;
      dealerRow.gmvVnd += order.amountVnd;
      dealerRow.commissionVnd += order.commissionVnd;
      byDealer.set(order.dealerId, dealerRow);
    }

    const depositsCollectedVnd = payments.reduce((sum, payment) => sum + payment.amountVnd, 0n);
    const refundsVnd = refunds.reduce((sum, refund) => sum + refund.amountVnd, 0n);
    // Platform commission must come from the order snapshots (netted: the
    // window's orders are already non-CANCELLED), never from the ledger —
    // a COMMISSION_ACCRUAL row stores the DEALER's earning (net - commission),
    // so summing it here would report dealer income as platform income.
    const commissionAccruedVnd = orders.reduce((sum, order) => sum + order.commissionVnd, 0n);
    // The dealer-side ledger flow in the window: accruals minus cancellation
    // reversals.
    const dealerEarningsAccruedVnd = ledger
      .filter((entry) => entry.type === 'COMMISSION_ACCRUAL' || entry.type === 'ADJUSTMENT')
      .reduce((sum, entry) => sum + (entry.direction === 'CREDIT' ? entry.amountVnd : -entry.amountVnd), 0n);
    const paidOutVnd = ledger
      .filter((entry) => entry.type === 'PAYOUT' && entry.direction === 'DEBIT')
      .reduce((sum, entry) => sum + entry.amountVnd, 0n);

    const topDealers = [...byDealer.entries()]
      .sort(([, a], [, b]) => (b.gmvVnd > a.gmvVnd ? 1 : b.gmvVnd < a.gmvVnd ? -1 : 0))
      .slice(0, 50);
    // Current ledger balance per dealer (not window-scoped), bounded to the
    // top-50 dealer list so the report can never fan out unboundedly.
    const balanceGroups = topDealers.length
      ? await this.prisma.ledgerEntry.groupBy({
          by: ['dealerId', 'direction'],
          _sum: { amountVnd: true },
          where: { dealerId: { in: topDealers.map(([dealerId]) => dealerId) } },
        })
      : [];
    const balances = new Map<string, bigint>();
    for (const [dealerId] of topDealers) {
      const credit = balanceGroups.find((group) => group.dealerId === dealerId && group.direction === 'CREDIT')?._sum.amountVnd ?? 0n;
      const debit = balanceGroups.find((group) => group.dealerId === dealerId && group.direction === 'DEBIT')?._sum.amountVnd ?? 0n;
      balances.set(dealerId, credit - debit);
    }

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
      byMonth: [...byMonth.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, row]) => ({
          month,
          orders: row.orders,
          gmvVnd: row.gmvVnd.toString(),
          netRevenueVnd: row.netRevenueVnd.toString(),
          commissionVnd: row.commissionVnd.toString(),
        })),
      byDealer: topDealers.map(([dealerId, row]) => ({
        dealerId,
        dealerName: row.dealerName,
        orders: row.orders,
        gmvVnd: row.gmvVnd.toString(),
        commissionVnd: row.commissionVnd.toString(),
        balanceVnd: (balances.get(dealerId) ?? 0n).toString(),
      })),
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

      const amountVnd = await this.availableBalanceOf(tx, dto.dealerId);
      if (amountVnd <= 0n) throw new BadRequestException('No balance available for payout');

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
        meta: { dealerId: payout.dealerId, amountVnd: payout.amountVnd.toString(), periodStart: periodStart.toISOString(), periodEnd: periodEnd.toISOString() },
      });
      return payout;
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

  listLedger(dealerId?: string) {
    return this.prisma.ledgerEntry.findMany({
      where: dealerId ? { dealerId } : {},
      include: { dealer: DEALER_INCLUDE },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }
}
