import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { FinanceInsightsService, financeInsightsCsv } from './insights.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard)
export class FinanceInsightsController {
  constructor(private readonly financeInsights: FinanceInsightsService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Cross-dimension finance detail backing the admin finance hub. */
  @Get('admin/finance/insights')
  insights(@CurrentUser() user: AdminUser, @Query('from') from?: string, @Query('to') to?: string) {
    this.requireAdmin(user);
    return this.financeInsights.insights({ from, to });
  }

  /** Long-format detailed export: one row per section/group/status, ready for Excel pivoting. */
  @Get('admin/reports/finance-insights.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="finance-insights.csv"')
  async insightsCsv(@CurrentUser() user: AdminUser, @Query('from') from?: string, @Query('to') to?: string) {
    this.requireAdmin(user);
    return financeInsightsCsv(await this.financeInsights.insights({ from, to }));
  }
}
