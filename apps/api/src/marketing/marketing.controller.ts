import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SubscribeNewsletterDto, TrackCampaignEventDto, ValidateCouponDto } from './dto';
import { MarketingService } from './marketing.service';

@Controller()
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get('marketing/banners')
  listBanners(@Query('placement') placement?: string) {
    return this.marketing.listBanners(placement || 'HOME_HERO');
  }

  @Post('marketing/newsletter/subscribe')
  subscribe(@Body() dto: SubscribeNewsletterDto) {
    return this.marketing.subscribeNewsletter(dto);
  }

  @Post('marketing/track')
  track(@Body() dto: TrackCampaignEventDto) {
    return this.marketing.trackEvent(dto);
  }

  @Post('marketing/coupons/validate')
  @UseGuards(AuthGuard)
  validateCoupon(@CurrentUser() user: { sub: string }, @Body() dto: ValidateCouponDto) {
    return this.marketing.previewCoupon(user.sub, dto);
  }
}
