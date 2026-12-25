import { Controller, ForbiddenException, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ReferralService } from './referral.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller('admin/referrals')
@UseGuards(AuthGuard)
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
  reward(@CurrentUser() user: AdminUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.referrals.markRewarded(user.sub, id);
  }
}
