import { Controller, Body, ForbiddenException, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { MarkReferralRewardedDto } from './dto';
import { ReferralService } from './referral.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller('admin/referrals')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminReferralController {
  constructor(private readonly referrals: ReferralService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Admin operations queue: status-filtered, paginated referral rows + summary. */
  @Get()
  list(
    @CurrentUser() user: AdminUser,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.referrals.adminList({ status, page, limit });
  }

  /** Manual fulfilment edge: QUALIFIED -> REWARDED (single-shot, audited, notified). */
  @Post(':id/reward')
  reward(@CurrentUser() user: AdminUser, @Param('id') id: string, @Body() dto: MarkReferralRewardedDto) {
    this.requireAdmin(user);
    return this.referrals.markRewarded(user.sub, id, dto.fulfilmentRef);
  }
}
