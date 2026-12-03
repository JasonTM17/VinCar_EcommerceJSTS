import { BadRequestException, Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AnalyticsService } from './analytics.service';

export const SERIES_DEFAULT_DAYS = 30;
export const SERIES_MAX_DAYS = 90;

/** Clamp semantics: absent -> 30, out-of-range integers are clamped, junk is a 400. */
export function parseSeriesDays(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return SERIES_DEFAULT_DAYS;
  if (!/^\d+$/.test(raw.trim())) throw new BadRequestException(`days must be an integer between 1 and ${SERIES_MAX_DAYS}`);
  return Math.min(SERIES_MAX_DAYS, Math.max(1, Number(raw.trim())));
}

@Controller('admin')
@UseGuards(AuthGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('analytics')
  dashboard(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.analytics.dashboard();
  }

  /**
   * Per-day time series + segmentation for the stats page. `days` is clamped
   * into 1..90 (default 30); a non-numeric value is rejected before any query.
   */
  @Get('analytics/series')
  series(@CurrentUser() user: { role: string }, @Query('days') days?: string) {
    this.requireAdmin(user);
    return this.analytics.series(parseSeriesDays(days));
  }

  /**
   * Authorized CSV export. Filters are applied server-side and the caller's permission
   * is checked before any row leaves the process.
   */
  @Get('reports/orders.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="orders.csv"')
  async exportOrders(@CurrentUser() user: { role: string }, @Query('status') status?: string) {
    this.requireAdmin(user);
    if (status && !/^[A-Z_]{3,40}$/.test(status)) throw new BadRequestException('Invalid status filter');

    const orders = await this.analytics.exportOrders(status);
    const header = 'order_id,status,amount_vnd,deposit_vnd,dealer_id,created_at';
    const rows = orders.map((order) =>
      [order.id, order.status, order.amountVnd.toString(), order.depositVnd.toString(), order.dealerId, order.createdAt.toISOString()].join(','),
    );
    return [header, ...rows].join('\n');
  }
}
