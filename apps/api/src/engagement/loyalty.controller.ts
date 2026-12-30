import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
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
}
