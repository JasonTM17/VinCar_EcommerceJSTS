import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { JoinWaitlistDto } from './engagement.dto';
import type { AuthUser } from './engagement.types';
import { WaitlistService } from './waitlist.service';
import { WAITLIST_RATE_LIMIT, WAITLIST_RATE_TTL_MS } from './waitlist.constants';

@Controller()
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  /** Public demand capture, tighter than the global ceiling; optionally links the signed-in account. */
  @Post('waitlist')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ default: { limit: WAITLIST_RATE_LIMIT, ttl: WAITLIST_RATE_TTL_MS } })
  join(@CurrentUser() user: AuthUser | null | undefined, @Body() dto: JoinWaitlistDto) {
    return this.waitlist.join(dto, user ?? null);
  }

  @Get('me/waitlist')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: AuthUser) {
    return this.waitlist.listMine(user);
  }

  @Delete('me/waitlist/:id')
  @UseGuards(AuthGuard)
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.waitlist.cancelMine(user, id);
  }
}
