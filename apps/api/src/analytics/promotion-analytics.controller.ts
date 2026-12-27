import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import {
  buildPromotionPerformanceCsv,
  PromotionAnalyticsService,
  resolvePromotionAnalyticsWindow,
} from './promotion-analytics.service';

interface AdminUser {
  role: string;
}

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class PromotionAnalyticsController {
  constructor(private readonly promotionAnalytics: PromotionAnalyticsService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Admin-only promotion, quote funnel and coupon performance report over a bounded UTC window. */
  @Get('promotion-performance')
  performance(
    @CurrentUser() user: AdminUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    this.requireAdmin(user);
    const window = resolvePromotionAnalyticsWindow({ from, to });
    return this.promotionAnalytics.performance(window);
  }

  /** Authorized sectioned CSV export using the same window validation as the JSON report. */
  @Get('reports/promotion-performance.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="promotion-performance.csv"')
  async performanceCsv(
    @CurrentUser() user: AdminUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    this.requireAdmin(user);
    const window = resolvePromotionAnalyticsWindow({ from, to });
    const report = await this.promotionAnalytics.performance(window);
    return `${UTF8_BOM}${buildPromotionPerformanceCsv(report)}`;
  }
}
