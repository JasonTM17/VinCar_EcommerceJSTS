import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { RedeemLoyaltyRewardDto } from './engagement.dto';
import type { AuthUser } from './engagement.types';
import { LoyaltyService } from './loyalty.service';

@Controller()
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get('me/loyalty')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: AuthUser) {
    return this.loyalty.mine(user.sub);
  }

  @Post('me/loyalty/redeem')
  @UseGuards(AuthGuard)
  redeem(@CurrentUser() user: AuthUser, @Body() dto: RedeemLoyaltyRewardDto) {
    return this.loyalty.redeem(user.sub, { rewardKey: dto.rewardKey });
  }
}
