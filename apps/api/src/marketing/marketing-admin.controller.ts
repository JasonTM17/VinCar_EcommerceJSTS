import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import {
  AddCampaignSpendDto,
  CreateBannerDto,
  CreateCampaignDto,
  CreateCouponDto,
  RecordCampaignEventDto,
  UpdateBannerDto,
  UpdateBannerStatusDto,
  UpdateCampaignDto,
  UpdateCampaignStatusDto,
  UpdateCouponStatusDto,
} from './dto';
import { MarketingService } from './marketing.service';

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class MarketingAdminController {
  constructor(private readonly marketing: MarketingService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('admin/coupons')
  listCoupons(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.marketing.listCoupons();
  }

  @Post('admin/coupons')
  createCoupon(@CurrentUser() user: { sub: string; role: string }, @Body() dto: CreateCouponDto) {
    this.requireAdmin(user);
    return this.marketing.createCoupon(dto, user.sub);
  }

  @Patch('admin/coupons/:id/status')
  setCouponStatus(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateCouponStatusDto) {
    this.requireAdmin(user);
    return this.marketing.setCouponStatus(id, dto.status, user.sub);
  }

  @Get('admin/campaigns')
  listCampaigns(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.marketing.listCampaigns();
  }

  /** Per-campaign funnel/ROAS deep dive with a 30-day daily series. */
  @Get('admin/campaigns/:id/stats')
  campaignStats(@CurrentUser() user: { role: string }, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.marketing.campaignStats(id);
  }

  @Post('admin/campaigns')
  createCampaign(@CurrentUser() user: { sub: string; role: string }, @Body() dto: CreateCampaignDto) {
    this.requireAdmin(user);
    return this.marketing.createCampaign(dto, user.sub);
  }

  @Patch('admin/campaigns/:id')
  updateCampaign(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateCampaignDto) {
    this.requireAdmin(user);
    return this.marketing.updateCampaign(id, dto, user.sub);
  }

  @Patch('admin/campaigns/:id/status')
  setCampaignStatus(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateCampaignStatusDto) {
    this.requireAdmin(user);
    return this.marketing.setCampaignStatus(id, dto.status, user.sub);
  }

  @Post('admin/campaigns/:id/spend')
  addSpend(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: AddCampaignSpendDto) {
    this.requireAdmin(user);
    return this.marketing.addCampaignSpend(id, dto, user.sub);
  }

  @Post('admin/campaigns/:id/events')
  recordEvents(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: RecordCampaignEventDto) {
    this.requireAdmin(user);
    return this.marketing.recordCampaignEvents(id, dto, user.sub);
  }

  @Get('admin/newsletter/subscribers')
  listSubscribers(@CurrentUser() user: { role: string }, @Query('status') status?: string) {
    this.requireAdmin(user);
    return this.marketing.listSubscribers(status);
  }

  @Get('admin/marketing/overview')
  overview(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.marketing.overview();
  }

  @Get('admin/banners')
  listAdminBanners(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.marketing.listAdminBanners();
  }

  @Post('admin/banners')
  createBanner(@CurrentUser() user: { sub: string; role: string }, @Body() dto: CreateBannerDto) {
    this.requireAdmin(user);
    return this.marketing.createBanner(dto, user.sub);
  }

  @Patch('admin/banners/:id')
  updateBanner(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateBannerDto) {
    this.requireAdmin(user);
    return this.marketing.updateBanner(id, dto, user.sub);
  }

  @Patch('admin/banners/:id/status')
  setBannerStatus(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateBannerStatusDto) {
    this.requireAdmin(user);
    return this.marketing.setBannerStatus(id, dto.status, user.sub);
  }
}
