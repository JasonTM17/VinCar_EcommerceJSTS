import { BadRequestException, Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM, csvLine } from '../common/csv';
import { AnalyticsService, ExperimentRequestOptions } from './analytics.service';
import {
  DEFAULT_ALPHA,
  DEFAULT_BASELINE_RATE,
  DEFAULT_MDE_RELATIVE,
  DEFAULT_POWER,
  EXPERIMENT_NAMES,
  isExperimentName,
  type ExperimentName,
} from './experiments';

export const SERIES_DEFAULT_DAYS = 30;
export const SERIES_MAX_DAYS = 90;

/**
 * Admin analytics reads may be stored only in the user's browser (`private`)
 * and must revalidate with the origin before every reuse (`no-cache`).
 *
 * Safety: shared caches never store the response; every browser reuse sends a
 * conditional request that runs the same AuthGuard/RolesGuard, controller
 * role check, service feature-flag gate and fresh query first. Express emits a
 * weak ETag for successful JSON responses and only converts a matching GET/HEAD
 * 200 into a bodyless 304 after the handler succeeds, so logout, stale token,
 * role downgrade, gate-off, mutations or validation errors can never resurrect
 * a stale 200. The server-side micro-cache absorbs repeat computation; the
 * browser cache saves payload transfer via revalidation.
 */
export const ANALYTICS_CACHE_CONTROL = 'private, no-cache';

export const ALLOWED_EXPERIMENTS = EXPERIMENT_NAMES;
export type AllowedExperiment = ExperimentName;

const DECIMAL_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const END_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDecimalQuery(raw: unknown, name: string): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    throw new BadRequestException(`${name} must be a single decimal number`);
  }
  if (raw.trim() === '') return undefined;
  const text = raw.trim();
  if (!DECIMAL_PATTERN.test(text)) {
    throw new BadRequestException(`${name} must be a decimal number`);
  }
  const value = Number(text);
  if (!Number.isFinite(value)) throw new BadRequestException(`${name} must be a finite decimal number`);
  return value;
}

/**
 * Validates the experiment endpoint query before any database work:
 * - `experiment` defaults to `home_resume`; only allowlisted names pass.
 * - `baselineRate` is a fraction in (0, 1); UI percentages are divided by 100.
 * - `mdeRelative` is a relative lift in (0, 2], default 0.1 (+10%).
 * - `alpha` is in (0, 0.5), default 0.05 (two-sided); `power` in (0.5, 1),
 *   default 0.8.
 * - The implied variant rate baseline * (1 + mde) must stay below 1.
 * - `end` (optional) must be a YYYY-MM-DD day; `period()` rejects impossible
 *   calendar dates and applies Vietnam day boundaries in the service.
 */
export function parseExperimentQuery(q: Record<string, unknown>): ExperimentRequestOptions {
  if (q.experiment !== undefined && typeof q.experiment !== 'string') {
    throw new BadRequestException('experiment must be a single value');
  }
  const experiment = (q.experiment ?? '').trim() || 'home_resume';
  if (!isExperimentName(experiment)) {
    throw new BadRequestException('Unsupported experiment');
  }

  const baselineRate = parseDecimalQuery(q.baselineRate, 'baselineRate');
  if (baselineRate !== undefined && !(baselineRate > 0 && baselineRate < 1)) {
    throw new BadRequestException('baselineRate must be between 0 and 1');
  }

  const mde = parseDecimalQuery(q.mdeRelative, 'mdeRelative');
  const mdeRelative = mde ?? DEFAULT_MDE_RELATIVE;
  if (!(mdeRelative > 0 && mdeRelative <= 2)) {
    throw new BadRequestException('mdeRelative must be between 0 and 2');
  }

  const alpha = parseDecimalQuery(q.alpha, 'alpha') ?? DEFAULT_ALPHA;
  if (!(alpha > 0 && alpha < 0.5)) {
    throw new BadRequestException('alpha must be between 0 and 0.5');
  }

  const power = parseDecimalQuery(q.power, 'power') ?? DEFAULT_POWER;
  if (!(power > 0.5 && power < 1)) {
    throw new BadRequestException('power must be between 0.5 and 1');
  }

  const effectiveBaseline = baselineRate ?? DEFAULT_BASELINE_RATE;
  if (effectiveBaseline * (1 + mdeRelative) >= 1) {
    throw new BadRequestException('Implied variant rate must stay below 1');
  }

  if (q.end !== undefined && typeof q.end !== 'string') {
    throw new BadRequestException('end must be a single YYYY-MM-DD value');
  }
  let end: string | undefined;
  if (q.end !== undefined && q.end.trim() !== '') {
    end = q.end.trim();
    if (!END_DATE_PATTERN.test(end)) throw new BadRequestException('end must be YYYY-MM-DD');
  }

  return {
    experiment: experiment as AllowedExperiment,
    baselineRate,
    mdeRelative,
    alpha,
    power,
    end,
  };
}

/** Clamp semantics: absent -> 30, out-of-range integers are clamped, junk is a 400. */
export function parseSeriesDays(raw: unknown): number {
  if (raw === undefined) return SERIES_DEFAULT_DAYS;
  if (typeof raw !== 'string') {
    throw new BadRequestException(`days must be an integer between 1 and ${SERIES_MAX_DAYS}`);
  }
  if (raw.trim() === '') return SERIES_DEFAULT_DAYS;
  if (!/^\d+$/.test(raw.trim())) throw new BadRequestException(`days must be an integer between 1 and ${SERIES_MAX_DAYS}`);
  return Math.min(SERIES_MAX_DAYS, Math.max(1, Number(raw.trim())));
}

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get("analytics/journey")
  @Header('Cache-Control', ANALYTICS_CACHE_CONTROL)
  journey(@CurrentUser() user:{role:string},@Query() q:Record<string,string>){
    this.requireAdmin(user);
    return this.analytics.journey(parseSeriesDays(q.days),q);
  }

  /**
   * Disciplined A/B evaluation for a bounded window. Protected by the class
   * guards above and gated by `funnelDashboard` inside the service.
   */
  @Get('analytics/experiments')
  @Header('Cache-Control', ANALYTICS_CACHE_CONTROL)
  experiments(@CurrentUser() user: { role: string }, @Query() q: Record<string, string>) {
    this.requireAdmin(user);
    return this.analytics.experiments(parseSeriesDays(q.days), parseExperimentQuery(q));
  }

  @Get('analytics')
  @Header('Cache-Control', ANALYTICS_CACHE_CONTROL)
  dashboard(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.analytics.dashboard();
  }

  /**
   * Per-day time series + segmentation for the stats page. `days` is clamped
   * into 1..90 (default 30); a non-numeric value is rejected before any query.
   */
  @Get('analytics/series')
  @Header('Cache-Control', ANALYTICS_CACHE_CONTROL)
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
    const header = csvLine(['order_id', 'status', 'amount_vnd', 'deposit_vnd', 'dealer_id', 'created_at']);
    const rows = orders.map((order) =>
      csvLine([order.id, order.status, order.amountVnd.toString(), order.depositVnd.toString(), order.dealerId, order.createdAt.toISOString()]),
    );
    // BOM so Excel vi-VN reads the file as UTF-8 instead of mojibake.
    return `${UTF8_BOM}${[header, ...rows].join('\n')}`;
  }
}
