import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import { FinanceInsightsService, financeInsightsCsv } from './insights.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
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
    return `${UTF8_BOM}${financeInsightsCsv(await this.financeInsights.insights({ from, to }))}`;
  }
}
