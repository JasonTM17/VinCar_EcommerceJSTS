import { Injectable } from '@nestjs/common';
import { windowedMarketingTotals } from '../marketing/windowed-marketing';
import { PrismaService } from '../prisma/prisma.service';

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
