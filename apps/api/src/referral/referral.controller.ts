import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ValidateReferralDto } from './dto';
import { ReferralService } from './referral.service';

/** Public validation is intentionally tighter than the global 600/minute ceiling. */
const REFERRAL_VALIDATE_RATE_LIMIT = 20;

@Controller()
export class ReferralController {
  constructor(private readonly referrals: ReferralService) {}

  @Get('me/referral')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: { sub: string }) {
    return this.referrals.mine(user.sub);
  }

  /**
   * Public like the other pre-checkout helpers, but privacy-first: the response
   * carries only valid/invalid plus a masked display name, never an email/id.
   */
  @Post('referral/validate')
  @Throttle({ default: { limit: REFERRAL_VALIDATE_RATE_LIMIT, ttl: 60_000 } })
  validate(@Body() dto: ValidateReferralDto) {
    return this.referrals.validate(dto.code);
  }
}
