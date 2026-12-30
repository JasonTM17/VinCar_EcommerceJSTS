import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { CrmController } from './crm.controller';
import { CrmService } from './crm.service';

const ADMIN = { sub: 'admin-1', role: 'ADMIN' };
const ADMIN_NO_SUB = { role: 'ADMIN' };

function makeController() {
  const opportunities = jest.fn().mockResolvedValue({ summary: {}, data: [] });
  const activeCoupons = jest.fn().mockResolvedValue({ data: [] });
  const sendOffer = jest.fn().mockResolvedValue({ notificationId: 'n1', userId: 'u1', couponCode: null });
  const service = { opportunities, activeCoupons, sendOffer } as unknown as CrmService;
  const controller = new CrmController(service);
  return { controller, mocks: { opportunities, activeCoupons, sendOffer } };
}

describe('CrmController authz', () => {
  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('denies %s on every CRM surface', (role) => {
    const { controller, mocks } = makeController();
    const user = { sub: 'u1', role };
    expect(() => controller.opportunities(user)).toThrow(ForbiddenException);
    expect(() => controller.coupons(user)).toThrow(ForbiddenException);
    expect(() => controller.sendOffer(user, 'u1', {})).toThrow(ForbiddenException);
    expect(mocks.opportunities).not.toHaveBeenCalled();
    expect(mocks.activeCoupons).not.toHaveBeenCalled();
    expect(mocks.sendOffer).not.toHaveBeenCalled();
  });

  it('denies null/undefined users and admin tokens without a subject', () => {
    const { controller, mocks } = makeController();
    expect(() => controller.opportunities(null as unknown as { role?: string })).toThrow(ForbiddenException);
    expect(() => controller.coupons(undefined as unknown as { role?: string })).toThrow(ForbiddenException);
    expect(() => controller.opportunities(ADMIN_NO_SUB)).toThrow(ForbiddenException);
    expect(() => controller.sendOffer(ADMIN_NO_SUB, 'u1', {})).toThrow(ForbiddenException);
    expect(mocks.opportunities).not.toHaveBeenCalled();
    expect(mocks.sendOffer).not.toHaveBeenCalled();
  });
});

describe('CrmController routes', () => {
  it('parses opportunity query filters and rejects invalid input before touching the service', () => {
    const { controller, mocks } = makeController();

    controller.opportunities(ADMIN, 'TEST_DRIVE_FOLLOW_UP', '25', '60');
    expect(mocks.opportunities).toHaveBeenCalledWith({ type: 'TEST_DRIVE_FOLLOW_UP', limit: 25, days: 60 });

    controller.opportunities(ADMIN);
    expect(mocks.opportunities).toHaveBeenLastCalledWith({ type: 'ALL', limit: 50, days: 30 });

    expect(() => controller.opportunities(ADMIN, 'NOPE', '50', '30')).toThrow(BadRequestException);
    expect(() => controller.opportunities(ADMIN, 'ALL', '500', '30')).toThrow(BadRequestException);
    expect(() => controller.opportunities(ADMIN, 'ALL', '50', '2')).toThrow(BadRequestException);
    expect(mocks.opportunities).toHaveBeenCalledTimes(2);
  });

  it('lists active coupons for admins', () => {
    const { controller, mocks } = makeController();
    controller.coupons(ADMIN);
    expect(mocks.activeCoupons).toHaveBeenCalledTimes(1);
  });

  it('passes the authenticated actor and optional offer fields through', () => {
    const { controller, mocks } = makeController();
    controller.sendOffer(ADMIN, 'customer-1', { couponCode: 'SAVE10', message: 'Xin chào' });
    expect(mocks.sendOffer).toHaveBeenCalledWith({
      actorId: 'admin-1',
      userId: 'customer-1',
      couponCode: 'SAVE10',
      message: 'Xin chào',
    });

    controller.sendOffer(ADMIN, 'customer-2', {});
    expect(mocks.sendOffer).toHaveBeenLastCalledWith({
      actorId: 'admin-1',
      userId: 'customer-2',
      couponCode: undefined,
      message: undefined,
    });
  });
});
