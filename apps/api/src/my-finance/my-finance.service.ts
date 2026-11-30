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
    const [orders, paymentGroups, refundGroups, recentPayments] = await Promise.all([
      // One bounded read feeds every order-derived figure, so the summary cannot disagree with itself.
      this.prisma.order.findMany({
        where: { userId },
        select: { status: true, amountVnd: true, discountVnd: true },
        orderBy: { createdAt: 'desc' }, // newest rows survive if the bound ever overflows
        take: 10_000,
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

    let activeOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    let totalOrderValueVnd = 0n;
    let couponSavingsVnd = 0n;
    for (const order of orders) {
      if (order.status === 'CANCELLED') cancelledOrders += 1;
      else if (order.status === 'DELIVERED') deliveredOrders += 1;
      else activeOrders += 1; // anything still in flight counts as active
      if (order.status === 'CANCELLED') continue; // cancelled orders never count as spend
      totalOrderValueVnd += order.amountVnd;
      couponSavingsVnd += order.discountVnd;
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
        orders: orders.length,
        activeOrders,
        deliveredOrders,
        cancelledOrders,
        totalOrderValueVnd: totalOrderValueVnd.toString(),
        totalDepositsPaidVnd: depositsPaidVnd.toString(),
        pendingRefundsVnd: pendingRefundsVnd.toString(),
        couponSavingsVnd: couponSavingsVnd.toString(),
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
