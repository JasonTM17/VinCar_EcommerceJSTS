import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import {
  buildMarketingPacingCsv,
  MarketingPacingService,
  resolveAsOf,
} from './marketing-pacing.service';

interface SignedInUser {
  sub?: string;
  role?: string;
}

/**
 * Admin-only marketing budget pacing & optimization console API.
 * Fail-closed role check runs before any query or parameter parsing.
 */
@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class MarketingPacingController {
  constructor(private readonly pacingService: MarketingPacingService) {}

  private requireAdmin(user: SignedInUser | undefined) {
    if (!user || user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('admin/marketing/pacing')
  pacing(@CurrentUser() user: SignedInUser, @Query('at') at?: string) {
    this.requireAdmin(user);
    const asOf = resolveAsOf(at);
    return this.pacingService.pacing(asOf);
  }

  @Get('admin/reports/marketing-pacing.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="marketing-pacing.csv"')
  async pacingCsv(@CurrentUser() user: SignedInUser, @Query('at') at?: string) {
    this.requireAdmin(user);
    const asOf = resolveAsOf(at);
    const report = await this.pacingService.pacing(asOf);
    return `${UTF8_BOM}${buildMarketingPacingCsv(report)}`;
  }
}
