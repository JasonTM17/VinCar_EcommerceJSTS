import { ForbiddenException } from '@nestjs/common';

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

import { MarketingAdminController } from './marketing-admin.controller';

import { MarketingService } from './marketing.service';

describe('MarketingAdminController', () => {
  const marketingApi = {
    listCoupons: jest.fn(),
    createCoupon: jest.fn(),
    setCouponStatus: jest.fn(),
    listCampaigns: jest.fn(),
    campaignStats: jest.fn(),
    createCampaign: jest.fn(),
    updateCampaign: jest.fn(),
    setCampaignStatus: jest.fn(),
    addCampaignSpend: jest.fn(),
    recordCampaignEvents: jest.fn(),
    listSubscribers: jest.fn(),
    overview: jest.fn(),
    listAdminBanners: jest.fn(),
    createBanner: jest.fn(),
    updateBanner: jest.fn(),
    setBannerStatus: jest.fn(),
  };
  const controller = new MarketingAdminController(marketingApi as unknown as MarketingService);

  beforeEach(() => jest.clearAllMocks());

  const dto = {} as never;

  const asAdmin = { sub: 'admin-1', role: 'ADMIN' };
  const asCustomer = { sub: 'u1', role: 'CUSTOMER' };
  const asDealerManager = { sub: 'm1', role: 'DEALER_MANAGER' };

  // [controller method, service method it must reach, invocation]
  const routes: Array<[string, keyof typeof marketingApi, (user: { sub: string; role: string }) => unknown]> = [
    ['listCoupons', 'listCoupons', (user) => controller.listCoupons(user)],
    ['createCoupon', 'createCoupon', (user) => controller.createCoupon(user, dto as CreateCouponDto)],
    ['setCouponStatus', 'setCouponStatus', (user) => controller.setCouponStatus(user, 'c1', dto as UpdateCouponStatusDto)],
    ['listCampaigns', 'listCampaigns', (user) => controller.listCampaigns(user)],
    ['campaignStats', 'campaignStats', (user) => controller.campaignStats(user, 'c1')],
    ['createCampaign', 'createCampaign', (user) => controller.createCampaign(user, dto as CreateCampaignDto)],
    ['updateCampaign', 'updateCampaign', (user) => controller.updateCampaign(user, 'c1', dto as UpdateCampaignDto)],
    ['setCampaignStatus', 'setCampaignStatus', (user) => controller.setCampaignStatus(user, 'c1', dto as UpdateCampaignStatusDto)],
    ['addSpend', 'addCampaignSpend', (user) => controller.addSpend(user, 'c1', dto as AddCampaignSpendDto)],
    ['recordEvents', 'recordCampaignEvents', (user) => controller.recordEvents(user, 'c1', dto as RecordCampaignEventDto)],
    ['listSubscribers', 'listSubscribers', (user) => controller.listSubscribers(user)],
    ['overview', 'overview', (user) => controller.overview(user)],
    ['listAdminBanners', 'listAdminBanners', (user) => controller.listAdminBanners(user)],
    ['createBanner', 'createBanner', (user) => controller.createBanner(user, dto as CreateBannerDto)],
    ['updateBanner', 'updateBanner', (user) => controller.updateBanner(user, 'b1', dto as UpdateBannerDto)],
    ['setBannerStatus', 'setBannerStatus', (user) => controller.setBannerStatus(user, 'b1', dto as UpdateBannerStatusDto)],
  ];

  it.each(routes)('denies non-admin callers on %s and never touches the service', (_name, serviceMethod, call) => {
    expect(() => call(asCustomer)).toThrow(ForbiddenException);
    expect(() => call(asDealerManager)).toThrow(ForbiddenException);
    expect(marketingApi[serviceMethod]).not.toHaveBeenCalled();
  });

  it.each(routes)('forwards %s to the service for ADMIN', async (_name, serviceMethod, call) => {
    await call(asAdmin);
    expect(marketingApi[serviceMethod]).toHaveBeenCalledTimes(1);
  });

  it('attributes created coupons to the calling admin', async () => {
    await controller.createCoupon(asAdmin, dto as CreateCouponDto);
    expect(marketingApi.createCoupon).toHaveBeenCalledWith(dto, 'admin-1');
  });

  it('attributes banner updates to the calling admin', async () => {
    await controller.updateBanner(asAdmin, 'b1', dto as UpdateBannerDto);
    expect(marketingApi.updateBanner).toHaveBeenCalledWith('b1', dto, 'admin-1');
  });
});
