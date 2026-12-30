import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthGuard } from '../auth/auth.guard';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { ROLES_KEY } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminLoyaltyController } from './admin-loyalty.controller';
import { AdminWaitlistController } from './admin-waitlist.controller';
import { RedeemLoyaltyRewardDto } from './engagement.dto';
import { LoyaltyController } from './loyalty.controller';
import { WaitlistController } from './waitlist.controller';

describe('WaitlistController', () => {
  it('delegates public join, authenticated me list and owner cancel', async () => {
    const waitlist = {
      join: jest.fn().mockResolvedValue({ id: 'w1', status: 'WAITING', already: false }),
      listMine: jest.fn().mockResolvedValue([]),
      cancelMine: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const controller = new WaitlistController(waitlist as never);
    await expect(controller.join(null, { email: 'a@b.co', modelId: 'm1' })).resolves.toEqual({
      id: 'w1',
      status: 'WAITING',
      already: false,
    });
    expect(waitlist.join).toHaveBeenCalledWith({ email: 'a@b.co', modelId: 'm1' }, null);
    const user = { sub: 'u1', email: 'a@b.co' };
    await controller.join(user, { email: 'a@b.co', modelId: 'm1' });
    expect(waitlist.join).toHaveBeenLastCalledWith({ email: 'a@b.co', modelId: 'm1' }, user);
    await expect(controller.mine(user)).resolves.toEqual([]);
    expect(waitlist.listMine).toHaveBeenCalledWith(user);
    await expect(controller.cancel(user, 'w1')).resolves.toEqual({ count: 1 });
    expect(waitlist.cancelMine).toHaveBeenCalledWith(user, 'w1');
  });

  it('rate-limits public POST /waitlist to 20 per minute', () => {
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', WaitlistController.prototype.join)).toBe(20);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', WaitlistController.prototype.join)).toBe(60_000);
  });

  it('protects /me/waitlist routes with AuthGuard and uses optional auth on public join', () => {
    for (const handler of [WaitlistController.prototype.mine, WaitlistController.prototype.cancel]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(AuthGuard);
    }
    expect(Reflect.getMetadata(GUARDS_METADATA, WaitlistController.prototype.join)).toContain(OptionalAuthGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, WaitlistController.prototype.join)).not.toContain(AuthGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, LoyaltyController.prototype.mine)).toContain(AuthGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, LoyaltyController.prototype.redeem)).toContain(AuthGuard);
  });
});

describe('admin engagement controllers', () => {
  const admin = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
  const customer = { sub: 'c1', email: 'c@example.test', role: 'CUSTOMER' };

  it('declares class-level AuthGuard + RolesGuard + ADMIN role on both admin controllers', () => {
    for (const controller of [AdminWaitlistController, AdminLoyaltyController]) {
      const guards = Reflect.getMetadata(GUARDS_METADATA, controller);
      expect(guards).toEqual(expect.arrayContaining([AuthGuard, RolesGuard]));
      expect(Reflect.getMetadata(ROLES_KEY, controller)).toEqual(['ADMIN']);
    }
  });

  it('rejects non-ADMIN roles before touching services', () => {
    const waitlist = { adminList: jest.fn(), notify: jest.fn(), updateStatus: jest.fn() };
    const waitlistController = new AdminWaitlistController(waitlist as never);
    expect(() => waitlistController.list(customer, undefined, undefined, '1', '10')).toThrow(ForbiddenException);
    expect(() => waitlistController.notify(customer, 'w1')).toThrow(ForbiddenException);
    expect(() => waitlistController.updateStatus(customer, 'w1', { status: 'FULFILLED' })).toThrow(ForbiddenException);
    expect(waitlist.adminList).not.toHaveBeenCalled();

    const loyalty = { adminList: jest.fn() };
    const loyaltyController = new AdminLoyaltyController(loyalty as never);
    expect(() => loyaltyController.list(customer, 'GOLD', 'an', '1', '10')).toThrow(ForbiddenException);
    expect(loyalty.adminList).not.toHaveBeenCalled();
  });

  it('forwards query, actor and dto for ADMIN', async () => {
    const waitlist = {
      adminList: jest.fn().mockResolvedValue({ data: [] }),
      notify: jest.fn().mockResolvedValue({ id: 'w1', status: 'NOTIFIED' }),
      updateStatus: jest.fn().mockResolvedValue({ id: 'w1', status: 'FULFILLED' }),
    };
    const waitlistController = new AdminWaitlistController(waitlist as never);
    await waitlistController.list(admin, 'WAITING', 'model-1', '2', '10');
    expect(waitlist.adminList).toHaveBeenCalledWith({ status: 'WAITING', modelId: 'model-1', page: '2', limit: '10' });
    await waitlistController.notify(admin, 'w1');
    expect(waitlist.notify).toHaveBeenCalledWith('admin-1', 'w1');
    await waitlistController.updateStatus(admin, 'w1', { status: 'FULFILLED' });
    expect(waitlist.updateStatus).toHaveBeenCalledWith('admin-1', 'w1', 'FULFILLED');

    const loyalty = { adminList: jest.fn().mockResolvedValue({ data: [] }) };
    const loyaltyController = new AdminLoyaltyController(loyalty as never);
    await loyaltyController.list(admin, 'GOLD', 'an', '2', '10');
    expect(loyalty.adminList).toHaveBeenCalledWith({ tier: 'GOLD', q: 'an', page: '2', limit: '10' });
  });

  it('delegates /me/loyalty to the authenticated subject', async () => {
    const loyalty = { mine: jest.fn().mockResolvedValue({ tier: 'BRONZE' }) };
    const controller = new LoyaltyController(loyalty as never);
    await expect(controller.mine({ sub: 'u-1' })).resolves.toEqual({ tier: 'BRONZE' });
    expect(loyalty.mine).toHaveBeenCalledWith('u-1');
  });

  it('delegates POST /me/loyalty/redeem to the authenticated subject with only the reward key', async () => {
    const loyalty = {
      redeem: jest.fn().mockResolvedValue({ redemption: { id: 'red-1', status: 'AVAILABLE' }, loyalty: {} }),
    };
    const controller = new LoyaltyController(loyalty as never);
    const dto = new RedeemLoyaltyRewardDto();
    dto.rewardKey = 'VOUCHER_1M';
    await expect(controller.redeem({ sub: 'u-1' }, dto)).resolves.toEqual({
      redemption: { id: 'red-1', status: 'AVAILABLE' },
      loyalty: {},
    });
    expect(loyalty.redeem).toHaveBeenCalledWith('u-1', { rewardKey: 'VOUCHER_1M' });
  });
});

describe('RedeemLoyaltyRewardDto validation', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
  const transform = (payload: unknown) =>
    pipe.transform(payload, { type: 'body', metatype: RedeemLoyaltyRewardDto });

  it.each(['VOUCHER_1M', 'VOUCHER_3M', 'VOUCHER_6M'])('accepts allowlisted reward %s', async (rewardKey) => {
    const dto = (await transform({ rewardKey })) as RedeemLoyaltyRewardDto;
    expect(dto).toBeInstanceOf(RedeemLoyaltyRewardDto);
    expect(dto.rewardKey).toBe(rewardKey);
  });

  it.each([
    {},
    { rewardKey: null },
    { rewardKey: 1 },
    { rewardKey: '' },
    { rewardKey: ' VOUCHER_1M ' },
    { rewardKey: 'voucher_1m' },
    { rewardKey: 'VOUCHER_9M' },
  ])('rejects invalid payload %p with LOYALTY_REWARD_INVALID', async (payload) => {
    const error: unknown = await transform(payload).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('LOYALTY_REWARD_INVALID');
  });

  it('rejects extra properties such as a forged userId', async () => {
    const error: unknown = await transform({ rewardKey: 'VOUCHER_1M', userId: 'forged' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('userId');
  });
});
