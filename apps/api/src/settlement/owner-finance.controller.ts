import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import { OwnerFinanceService, ownerFinanceCsv } from './owner-finance.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class OwnerFinanceController {
  constructor(private readonly ownerFinance: OwnerFinanceService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Business-owner cockpit: P&L, cash flow, obligations, budgets, concentration, alerts. */
  @Get('admin/finance/owner')
  summary(
    @CurrentUser() user: AdminUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('granularity') granularity?: string,
  ) {
    this.requireAdmin(user);
    return this.ownerFinance.summary({ from, to, granularity });
  }

  /** Board-pack CSV export of the owner cockpit sections. */
  @Get('admin/reports/owner-finance.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="owner-finance.csv"')
  async summaryCsv(
    @CurrentUser() user: AdminUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('granularity') granularity?: string,
  ) {
    this.requireAdmin(user);
    // Excel vi-VN cần BOM để không lỗi dấu; nội dung CSV do service escape.
    return `${UTF8_BOM}${ownerFinanceCsv(await this.ownerFinance.summary({ from, to, granularity }))}`;
  }
}
