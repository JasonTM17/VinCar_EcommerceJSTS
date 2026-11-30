import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SettlementStatsService } from './stats.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard)
export class SettlementStatsController {
  constructor(private readonly settlementStats: SettlementStatsService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('admin/settlement/stats')
  stats(
    @CurrentUser() user: AdminUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('granularity') granularity?: string,
  ) {
    this.requireAdmin(user);
    return this.settlementStats.stats({ from, to, granularity });
  }

  /**
   * Authorized monthly finance export. Rows are zero-filled per calendar month
   * and rendered exactly like the analytics orders.csv export.
   */
  @Get('admin/reports/finance.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="finance.csv"')
  async financeCsv(@CurrentUser() user: AdminUser, @Query('from') from?: string, @Query('to') to?: string) {
    this.requireAdmin(user);
    const rows = await this.settlementStats.financeMonthly({ from, to });
    const header =
      'month,orders,gmv_vnd,net_revenue_vnd,coupon_discount_vnd,commission_vnd,deposits_collected_vnd,refunds_vnd';
    const lines = rows.map((row) =>
      [
        row.month,
        row.orders,
        row.gmvVnd,
        row.netRevenueVnd,
        row.couponDiscountVnd,
        row.commissionVnd,
        row.depositsCollectedVnd,
        row.refundsVnd,
      ].join(','),
    );
    return [header, ...lines].join('\n');
  }
}
