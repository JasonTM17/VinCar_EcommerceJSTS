import { ForbiddenException } from '@nestjs/common';
import { AdminReferralController } from './admin-referral.controller';
import { ReferralController } from './referral.controller';

describe('ReferralController', () => {
  it('scopes /me/referral to the authenticated user subject', () => {
    const referrals = { mine: jest.fn().mockReturnValue({ referralCode: 'LV-MINE1' }), validate: jest.fn() };
    const controller = new ReferralController(referrals as never);

    expect(controller.mine({ sub: 'user-1' })).toEqual({ referralCode: 'LV-MINE1' });
    expect(referrals.mine).toHaveBeenCalledWith('user-1');
    expect(referrals.validate).not.toHaveBeenCalled();
  });

  it('rate-limits public validation to 20 requests per minute', () => {
    // @nestjs/throttler stores method metadata on the handler function itself.
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', ReferralController.prototype.validate)).toBe(20);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', ReferralController.prototype.validate)).toBe(60_000);
  });

  it('delegates public validation without inventing identity data in the controller', () => {
    const referrals = { mine: jest.fn(), validate: jest.fn().mockReturnValue({ valid: true, referrerDisplayName: 'Nguyễn V. A***' }) };
    const controller = new ReferralController(referrals as never);

    expect(controller.validate({ code: 'LV-ABC123' })).toEqual({ valid: true, referrerDisplayName: 'Nguyễn V. A***' });
    expect(referrals.validate).toHaveBeenCalledWith('LV-ABC123');
  });
});

describe('AdminReferralController', () => {
  const admin = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
  const customer = { sub: 'c1', email: 'c@example.test', role: 'CUSTOMER' };
  const manager = { sub: 'm1', email: 'm@example.test', role: 'DEALER_MANAGER' };

  it('rejects non-ADMIN roles before touching the service', () => {
    const referrals = { adminList: jest.fn(), markRewarded: jest.fn() };
    const controller = new AdminReferralController(referrals as never);
    for (const user of [customer, manager]) {
      expect(() => controller.list(user, 'QUALIFIED', '1', '10')).toThrow(ForbiddenException);
      expect(() => controller.reward(user, 'ref-1', { fulfilmentRef: 'TXN-1' })).toThrow(ForbiddenException);
    }
    expect(referrals.adminList).not.toHaveBeenCalled();
    expect(referrals.markRewarded).not.toHaveBeenCalled();
  });

  it('forwards list filters and reward actor for ADMIN', async () => {
    const referrals = {
      adminList: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      markRewarded: jest.fn().mockResolvedValue({ id: 'ref-1', status: 'REWARDED' }),
    };
    const controller = new AdminReferralController(referrals as never);
    await controller.list(admin, 'QUALIFIED', '2', '10');
    expect(referrals.adminList).toHaveBeenCalledWith({ status: 'QUALIFIED', page: '2', limit: '10' });
    await controller.reward(admin, 'ref-1', { fulfilmentRef: 'TXN-2026-0001' });
    expect(referrals.markRewarded).toHaveBeenCalledWith('admin-1', 'ref-1', 'TXN-2026-0001');
  });
});
