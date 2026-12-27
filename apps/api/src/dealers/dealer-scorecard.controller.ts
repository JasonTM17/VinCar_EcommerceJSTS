import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import { DealerScorecardService, dealerScorecardCsv } from './dealer-scorecard.service';

interface SignedInUser {
  sub?: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class DealerScorecardController {
  constructor(private readonly scorecardService: DealerScorecardService) {}

  private requireAdmin(user: { role?: string }) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Admin-only cross-dealer performance scorecard (ranked, explainable). */
  @Get('admin/dealer-scorecard')
  scorecard(
    @CurrentUser() user: SignedInUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('dealerId') dealerId?: string,
    @Query('staleDays') staleDays?: string,
  ) {
    this.requireAdmin(user);
    return this.scorecardService.scorecard({ from, to, dealerId, staleDays });
  }

  /** Ranked CSV export of the same scorecard, same query validation. */
  @Get('admin/reports/dealer-scorecard.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="dealer-scorecard.csv"')
  async scorecardCsv(
    @CurrentUser() user: SignedInUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('dealerId') dealerId?: string,
    @Query('staleDays') staleDays?: string,
  ) {
    this.requireAdmin(user);
    const scorecard = await this.scorecardService.scorecard({ from, to, dealerId, staleDays });
    return `${UTF8_BOM}${dealerScorecardCsv(scorecard)}`;
  }
}
