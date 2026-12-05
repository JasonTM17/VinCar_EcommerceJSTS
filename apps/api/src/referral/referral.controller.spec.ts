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
