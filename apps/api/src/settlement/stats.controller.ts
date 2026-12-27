import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM, csvLine } from '../common/csv';
import { SettlementStatsService } from './stats.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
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
    const header = csvLine([
      'month',
      'orders',
      'gmv_vnd',
      'net_revenue_vnd',
      'coupon_discount_vnd',
      'commission_vnd',
      'deposits_collected_vnd',
      'refunds_vnd',
      'partial',
    ]);
    const lines = rows.map((row) =>
      csvLine([
        row.month,
        row.orders,
        row.gmvVnd,
        row.netRevenueVnd,
        row.couponDiscountVnd,
        row.commissionVnd,
        row.depositsCollectedVnd,
        row.refundsVnd,
        row.partial ? 'partial' : 'full',
      ]),
    );
    // BOM để Excel vi-VN đọc đúng dấu; nội dung vẫn là CSV chuẩn RFC 4180.
    return `${UTF8_BOM}${[header, ...lines].join('\n')}`;
  }
}
