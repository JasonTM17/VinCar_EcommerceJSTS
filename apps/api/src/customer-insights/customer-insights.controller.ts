import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import {
  buildCustomerInsightsCsv,
  CustomerInsightsService,
  parseCustomerListQuery,
  parseInsightsQuery,
} from './customer-insights.service';

interface SignedInUser {
  sub?: string;
  role?: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class CustomerInsightsController {
  constructor(private readonly customerInsights: CustomerInsightsService) {}

  private requireAdmin(user: SignedInUser | null | undefined) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Admin-only RFM segmentation, cohort retention, top customers and alerts. */
  @Get('admin/customer-insights')
  insights(
    @CurrentUser() user: SignedInUser,
    @Query('days') days?: string,
    @Query('months') months?: string,
    @Query('at') at?: string,
  ) {
    this.requireAdmin(user);
    const params = parseInsightsQuery({ days, months, at });
    return this.customerInsights.insights(params);
  }

  /** Admin-only paginated customer list with segment filter, sort and masked emails. */
  @Get('admin/customer-insights/customers')
  customers(
    @CurrentUser() user: SignedInUser,
    @Query('segment') segment?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('sort') sort?: string,
  ) {
    this.requireAdmin(user);
    const query = parseCustomerListQuery({ segment, page, limit, sort });
    return this.customerInsights.listCustomers(query);
  }

  /** Authorized aggregate CSV export; same query validation, no customer PII rows. */
  @Get('admin/reports/customer-insights.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="customer-insights.csv"')
  async insightsCsv(
    @CurrentUser() user: SignedInUser,
    @Query('days') days?: string,
    @Query('months') months?: string,
    @Query('at') at?: string,
  ) {
    this.requireAdmin(user);
    const params = parseInsightsQuery({ days, months, at });
    const report = await this.customerInsights.insights(params);
    return `${UTF8_BOM}${buildCustomerInsightsCsv(report)}`;
  }
}
