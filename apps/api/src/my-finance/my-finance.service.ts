import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MyFinanceService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The buyer's own spend statistics. Every query carries the caller's userId in
   * its where clause before any sum runs, so the scope is fixed at the database
   * boundary — role is never consulted and can never widen the read.
   */
  async summary(userId: string) {
    const [orderStatusGroups, orderTotals, paymentGroups, refundGroups, recentPayments] = await Promise.all([
      // Server-side aggregation feeds every order-derived figure, so the totals
      // are exact no matter how many orders the buyer has — a row-capped slice
      // would silently stop counting past the cap.
      this.prisma.order.groupBy({ by: ['status'], where: { userId }, _count: { _all: true } }),
      // Cancelled orders never count as spend, so the sums exclude them in the where.
      this.prisma.order.aggregate({
        where: { userId, status: { not: 'CANCELLED' } },
        _sum: { amountVnd: true, discountVnd: true },
      }),
      // Deposit/refund scope rides the order relation; the status split is folded in JS.
      this.prisma.payment.groupBy({ by: ['status'], where: { order: { userId } }, _sum: { amountVnd: true } }),
      this.prisma.refund.groupBy({ by: ['status'], where: { order: { userId } }, _sum: { amountVnd: true } }),
      this.prisma.payment.findMany({
        where: { order: { userId } },
        select: {
          id: true,
          orderId: true,
          amountVnd: true,
          status: true,
          createdAt: true,
          order: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    let totalOrders = 0;
    let activeOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    for (const group of orderStatusGroups) {
      totalOrders += group._count._all;
      if (group.status === 'CANCELLED') cancelledOrders += group._count._all;
      else if (group.status === 'DELIVERED') deliveredOrders += group._count._all;
      else activeOrders += group._count._all; // anything still in flight counts as active
    }

    // Only SUCCEEDED money actually left the buyer's pocket; only REQUESTED refunds are still owed.
    const depositsPaidVnd = paymentGroups
      .filter((row) => row.status === 'SUCCEEDED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);
    const pendingRefundsVnd = refundGroups
      .filter((row) => row.status === 'REQUESTED')
      .reduce((sum, row) => sum + (row._sum.amountVnd ?? 0n), 0n);

    return {
      totals: {
        orders: totalOrders,
        activeOrders,
        deliveredOrders,
        cancelledOrders,
        totalOrderValueVnd: (orderTotals._sum.amountVnd ?? 0n).toString(),
        totalDepositsPaidVnd: depositsPaidVnd.toString(),
        pendingRefundsVnd: pendingRefundsVnd.toString(),
        couponSavingsVnd: (orderTotals._sum.discountVnd ?? 0n).toString(),
      },
      recentPayments: recentPayments.map((payment) => ({
        id: payment.id,
        orderId: payment.orderId,
        orderStatus: payment.order.status,
        amountVnd: payment.amountVnd.toString(),
        status: payment.status,
        createdAt: payment.createdAt,
      })),
    };
  }
}
