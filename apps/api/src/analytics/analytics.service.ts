import { Injectable } from '@nestjs/common';
import { eventBatchCount, MARKETING_EVENT_TYPES, windowedMarketingTotals } from '../marketing/windowed-marketing';
import { PrismaService } from '../prisma/prisma.service';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** No analytics read ever scans an unbounded result set. */
const ROW_LIMIT = 100_000;

/** UTC calendar day key ('YYYY-MM-DD') so buckets never drift with the server timezone. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

type QuoteSnapshotLike = {
  configuration?: { modelName?: unknown; modelSlug?: unknown };
};

/** Reads the model label captured in the quote snapshot at order time. */
function snapshotModel(snapshot: unknown): { modelName: string; modelSlug: string | null } {
  const config = (snapshot as QuoteSnapshotLike | null)?.configuration ?? {};
  const modelName = typeof config.modelName === 'string' && config.modelName.trim() !== '' ? config.modelName : 'Không xác định';
  const modelSlug = typeof config.modelSlug === 'string' && config.modelSlug.trim() !== '' ? config.modelSlug : null;
  return { modelName, modelSlug };
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Every figure here is derived from the database with an explicit formula, so the
   * dashboard cannot drift from the underlying orders.
   */
  async dashboard() {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const [orderGroups, paymentGroups, testDriveGroups, dealerGroups, refundGroups, campaignGroups, redemptionGroups, subscriberGroups, commissionTotals, ledgerDirectionGroups, payoutGroups, marketingEvents] = await Promise.all([
      this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.payment.groupBy({ by: ['status'], _sum: { amountVnd: true } }),
      this.prisma.testDrive.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.order.groupBy({ by: ['dealerId'], _count: { _all: true }, _sum: { amountVnd: true }, where: { status: { not: 'CANCELLED' } } }),
      this.prisma.refund.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amountVnd: true } }),
      this.prisma.marketingCampaign.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.couponRedemption.aggregate({ where: { createdAt: { gte: thirtyDaysAgo } }, _count: { _all: true }, _sum: { discountVnd: true } }),
      this.prisma.newsletterSubscriber.groupBy({ by: ['status'], _count: { _all: true } }),
      // Platform commission comes from the order snapshots, never from the
      // ledger: a COMMISSION_ACCRUAL row stores the dealer's EARNING.
      this.prisma.order.aggregate({ where: { status: { not: 'CANCELLED' } }, _sum: { commissionVnd: true } }),
      this.prisma.ledgerEntry.groupBy({ by: ['direction'], _sum: { amountVnd: true } }),
      this.prisma.payout.aggregate({ where: { status: { in: ['PENDING', 'APPROVED'] } }, _sum: { amountVnd: true } }),
      this.prisma.marketingEvent.findMany({
        where: { type: { in: ['SPEND', 'CONVERTED'] }, createdAt: { gte: thirtyDaysAgo } },
        select: { type: true, valueVnd: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: ROW_LIMIT,
      }),
    ]);

    const ordersByStatus = Object.fromEntries(orderGroups.map((row) => [row.status, row._count._all]));
    const totalOrders = orderGroups.reduce((sum, row) => sum + row._count._all, 0);
    const paidOrders = ordersByStatus.DEPOSIT_PAID ?? 0;
    const deliveredOrders = ordersByStatus.DELIVERED ?? 0;
    const cancelledOrders = ordersByStatus.CANCELLED ?? 0;

    const depositsVnd = paymentGroups
      .filter((row) => row.status === 'SUCCEEDED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const refundsVnd = refundGroups
      .filter((row) => row.status === 'REQUESTED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    const campaignsByStatus = Object.fromEntries(campaignGroups.map((row) => [row.status, row._count._all]));
    const subscribersByStatus = Object.fromEntries(subscriberGroups.map((row) => [row.status, row._count._all]));
    const windowedMarketing = windowedMarketingTotals(marketingEvents, thirtyDaysAgo);

    return {
      orders: {
        total: totalOrders,
        byStatus: ordersByStatus,
        // A deposit is the first committed step, so it is the funnel's conversion point.
        conversionRate: totalOrders === 0 ? 0 : Number(((paidOrders / totalOrders) * 100).toFixed(2)),
        completionRate: totalOrders === 0 ? 0 : Number(((deliveredOrders / totalOrders) * 100).toFixed(2)),
        cancelled: cancelledOrders,
      },
      money: {
        depositsCollectedVnd: depositsVnd.toString(),
        refundsPendingVnd: refundsVnd.toString(),
      },
      marketing: {
        campaignsByStatus,
        couponRedemptions30d: redemptionGroups._count._all,
        couponDiscountVnd30d: (redemptionGroups._sum.discountVnd ?? 0n).toString(),
        newsletterSubscribers: subscribersByStatus.SUBSCRIBED ?? 0,
        spendVnd30d: windowedMarketing.spendVnd.toString(),
        attributedValueVnd30d: windowedMarketing.attributedValueVnd.toString(),
        roas30d: windowedMarketing.roas,
      },
      finance: {
        // Realized platform commission over non-cancelled orders.
        commissionAccruedVnd: (commissionTotals._sum.commissionVnd ?? 0n).toString(),
        // What the platform currently owes dealers in total (ledger CREDIT - DEBIT).
        dealerEarningsVnd: (
          (ledgerDirectionGroups.find((group) => group.direction === 'CREDIT')?._sum.amountVnd ?? 0n) -
          (ledgerDirectionGroups.find((group) => group.direction === 'DEBIT')?._sum.amountVnd ?? 0n)
        ).toString(),
        pendingPayoutsVnd: (payoutGroups._sum.amountVnd ?? 0n).toString(),
      },
      testDrives: {
        total: testDriveGroups.reduce((sum, row) => sum + row._count._all, 0),
        byStatus: Object.fromEntries(testDriveGroups.map((row) => [row.status, row._count._all])),
      },
      dealers: dealerGroups.map((row) => ({
        dealerId: row.dealerId,
        orders: row._count._all,
        orderValueVnd: (row._sum.amountVnd ?? 0n).toString(),
      })),
    };
  }

  /**
   * Zero-filled per-day series for the last `days` UTC days (1..90, the
   * controller clamps): orders, succeeded deposits, booked test drives,
   * newsletter subscribes and marketing events by type — plus the windowed
   * segmentation: top vehicles, dealer leaderboard and the test-drive funnel.
   * Every query is bounded by the createdAt window and a row cap.
   */
  async series(days: number) {
    const to = new Date();
    const from = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()) - (days - 1) * MS_PER_DAY);
    const window = { createdAt: { gte: from, lte: to } };

    const [orders, payments, testDrives, subscribers, marketingEvents] = await Promise.all([
      this.prisma.order.findMany({
        where: window,
        select: { createdAt: true, status: true, amountVnd: true, dealerId: true, quote: { select: { snapshot: true } } },
        orderBy: { createdAt: 'asc' },
        take: ROW_LIMIT,
      }),
      this.prisma.payment.findMany({
        where: { status: 'SUCCEEDED', createdAt: { gte: from, lte: to } },
        select: { amountVnd: true, createdAt: true },
        take: ROW_LIMIT,
      }),
      this.prisma.testDrive.findMany({
        where: window,
        select: { createdAt: true, status: true, userId: true },
        take: ROW_LIMIT,
      }),
      this.prisma.newsletterSubscriber.findMany({
        where: { ...window, status: 'SUBSCRIBED' },
        select: { createdAt: true },
        take: ROW_LIMIT,
      }),
      this.prisma.marketingEvent.findMany({
        where: window,
        select: { type: true, valueVnd: true, metadata: true, createdAt: true },
        take: ROW_LIMIT,
      }),
    ]);

    const buckets = new Map<
      string,
      {
        date: string;
        orders: number;
        depositsVnd: bigint;
        testDrives: number;
        newsletterSubscribes: number;
        marketingEvents: Record<string, number>;
      }
    >();
    for (let cursor = new Date(from); dayKey(cursor) <= dayKey(to); cursor = new Date(cursor.getTime() + MS_PER_DAY)) {
      const key = dayKey(cursor);
      buckets.set(key, {
        date: key,
        orders: 0,
        depositsVnd: 0n,
        testDrives: 0,
        newsletterSubscribes: 0,
        marketingEvents: Object.fromEntries(MARKETING_EVENT_TYPES.map((type) => [type, 0])),
      });
    }

    for (const order of orders) {
      const bucket = buckets.get(dayKey(order.createdAt));
      if (bucket) bucket.orders += 1;
    }
    for (const payment of payments) {
      const bucket = buckets.get(dayKey(payment.createdAt));
      if (bucket) bucket.depositsVnd += payment.amountVnd;
    }
    for (const testDrive of testDrives) {
      // "Booked" per day counts confirmed bookings, the state a slot reservation reaches.
      if (testDrive.status === 'CONFIRMED' || testDrive.status === 'BOOKED') {
        const bucket = buckets.get(dayKey(testDrive.createdAt));
        if (bucket) bucket.testDrives += 1;
      }
    }
    for (const subscriber of subscribers) {
      const bucket = buckets.get(dayKey(subscriber.createdAt));
      if (bucket) bucket.newsletterSubscribes += 1;
    }
    for (const event of marketingEvents) {
      const bucket = buckets.get(dayKey(event.createdAt));
      if (!bucket) continue;
      // Funnel rows may represent a batch (metadata.batchCount); money rows count once.
      const count = event.type === 'SPEND' || event.type === 'CONVERTED' ? 1 : eventBatchCount(event.metadata);
      bucket.marketingEvents[event.type] = (bucket.marketingEvents[event.type] ?? 0) + count;
    }

    // Segmentation over the same window. Cancelled orders never count as revenue.
    const activeOrders = orders.filter((order) => order.status !== 'CANCELLED');

    const vehicleTotals = new Map<string, { modelName: string; modelSlug: string | null; orders: number; revenueVnd: bigint }>();
    for (const order of activeOrders) {
      const { modelName, modelSlug } = snapshotModel(order.quote?.snapshot);
      const key = modelSlug ?? modelName;
      const entry = vehicleTotals.get(key) ?? { modelName, modelSlug, orders: 0, revenueVnd: 0n };
      entry.orders += 1;
      entry.revenueVnd += order.amountVnd;
      vehicleTotals.set(key, entry);
    }
    const topVehiclesList = [...vehicleTotals.values()];
    const topVehicles = {
      byOrders: [...topVehiclesList]
        .sort((a, b) => b.orders - a.orders || (b.revenueVnd > a.revenueVnd ? 1 : b.revenueVnd < a.revenueVnd ? -1 : 0))
        .slice(0, 5)
        .map((entry) => ({ ...entry, revenueVnd: entry.revenueVnd.toString() })),
      byRevenue: [...topVehiclesList]
        .sort((a, b) => (b.revenueVnd > a.revenueVnd ? 1 : b.revenueVnd < a.revenueVnd ? -1 : b.orders - a.orders))
        .slice(0, 5)
        .map((entry) => ({ ...entry, revenueVnd: entry.revenueVnd.toString() })),
    };

    const dealerTotals = new Map<string, { dealerId: string; orders: number; revenueVnd: bigint }>();
    for (const order of activeOrders) {
      const entry = dealerTotals.get(order.dealerId) ?? { dealerId: order.dealerId, orders: 0, revenueVnd: 0n };
      entry.orders += 1;
      entry.revenueVnd += order.amountVnd;
      dealerTotals.set(order.dealerId, entry);
    }
    const dealerLeaderboard = [...dealerTotals.values()]
      .sort((a, b) => (b.revenueVnd > a.revenueVnd ? 1 : b.revenueVnd < a.revenueVnd ? -1 : b.orders - a.orders))
      .slice(0, 20)
      .map((entry) => ({ ...entry, revenueVnd: entry.revenueVnd.toString() }));

    // Test-drive funnel across the window. The booking states in the schema are
    // CONFIRMED (booked) and CANCELLED; REQUESTED/COMPLETED are counted too so a
    // future status change shows up instead of vanishing.
    let requested = 0;
    let booked = 0;
    let completed = 0;
    let cancelled = 0;
    const bookedUserIds = new Set<string>();
    for (const testDrive of testDrives) {
      if (testDrive.status === 'REQUESTED') requested += 1;
      else if (testDrive.status === 'CONFIRMED' || testDrive.status === 'BOOKED') {
        booked += 1;
        bookedUserIds.add(testDrive.userId);
      } else if (testDrive.status === 'COMPLETED') completed += 1;
      else if (testDrive.status === 'CANCELLED') cancelled += 1;
    }
    // booked -> order conversion: windowed orders placed by users who booked a test drive in the window.
    const bookedToOrder =
      bookedUserIds.size === 0
        ? 0
        : await this.prisma.order.count({ where: { ...window, userId: { in: [...bookedUserIds] } } });
    const testDriveFunnel = {
      requested,
      booked,
      completed,
      cancelled,
      bookedToOrder,
      conversionRate: booked === 0 ? 0 : Number(((bookedToOrder / booked) * 100).toFixed(2)),
    };

    return {
      days,
      from: from.toISOString(),
      to: to.toISOString(),
      series: [...buckets.values()].map((bucket) => ({ ...bucket, depositsVnd: bucket.depositsVnd.toString() })),
      topVehicles,
      dealerLeaderboard,
      testDriveFunnel,
    };
  }

  /** Bounded export so a report can never scan an unbounded result set. */
  async exportOrders(status?: string) {
    return this.prisma.order.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 10_000,
      select: { id: true, status: true, amountVnd: true, depositVnd: true, dealerId: true, createdAt: true },
    });
  }
}
