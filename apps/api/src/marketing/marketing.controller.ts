import { Body, Controller, Get, Header, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SubscribeNewsletterDto, TrackCampaignEventDto, UnsubscribeNewsletterDto, ValidateCouponDto } from './dto';
import { MarketingService } from './marketing.service';

// Public marketing endpoints carry tighter limits than the global 600/min
// ceiling so anonymous tracking/newsletter traffic cannot flood the tables.
const NEWSLETTER_RATE_LIMIT = 20;
const TRACKING_RATE_LIMIT = 120;
const COUPON_VALIDATE_RATE_LIMIT = 30;

@Controller()
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get('marketing/banners')
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  listBanners(@Query('placement') placement?: string) {
    return this.marketing.listBanners(placement || 'HOME_HERO');
  }

  @Post('marketing/newsletter/subscribe')
  @Throttle({ default: { limit: NEWSLETTER_RATE_LIMIT, ttl: 60_000 } })
  subscribe(@Body() dto: SubscribeNewsletterDto) {
    return this.marketing.subscribeNewsletter(dto);
  }

  @Post('marketing/newsletter/unsubscribe')
  @Throttle({ default: { limit: NEWSLETTER_RATE_LIMIT, ttl: 60_000 } })
  unsubscribe(@Body() dto: UnsubscribeNewsletterDto) {
    return this.marketing.unsubscribeNewsletter(dto);
  }

  @Post('marketing/track')
  @Throttle({ default: { limit: TRACKING_RATE_LIMIT, ttl: 60_000 } })
  track(@Body() dto: TrackCampaignEventDto) {
    return this.marketing.trackEvent(dto);
  }

  @Post('marketing/coupons/validate')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: COUPON_VALIDATE_RATE_LIMIT, ttl: 60_000 } })
  validateCoupon(@CurrentUser() user: { sub: string }, @Body() dto: ValidateCouponDto) {
    return this.marketing.previewCoupon(user.sub, dto);
  }
}
