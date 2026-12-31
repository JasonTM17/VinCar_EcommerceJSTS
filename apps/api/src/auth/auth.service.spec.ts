import { BadRequestException, ConflictException, UnauthorizedException } from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';

import * as bcrypt from 'bcryptjs';

import { PrismaService } from '../prisma/prisma.service';

import { AuthService } from './auth.service';

jest.mock('bcryptjs', () => ({ hash: jest.fn(), compare: jest.fn() }));

describe('AuthService', () => {
  const findUnique = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const outboxCreate = jest.fn();
  const couponFindMany = jest.fn();
  const couponRedemptionCount = jest.fn();
  const tx = {
    user: { create },
    outboxEvent: { create: outboxCreate },
    coupon: { findMany: couponFindMany },
    couponRedemption: { count: couponRedemptionCount },
  };
  const transaction = jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx));
  const prisma = {
    user: { findUnique, create, update },
    outboxEvent: { create: outboxCreate },
    coupon: { findMany: couponFindMany },
    couponRedemption: { count: couponRedemptionCount },
    $transaction: transaction,
  } as unknown as PrismaService;
  const sign = jest.fn().mockReturnValue('signed-jwt');
  const verify = jest.fn();
  const service = new AuthService(prisma, { sign, verify } as unknown as JwtService);

  const bcryptMock = bcrypt as unknown as { hash: jest.Mock; compare: jest.Mock };

  const storedUser = {
    id: 'user-1',
    email: 'ann@example.com',
    name: 'Ann',
    role: 'CUSTOMER',
    tokenVersion: 0,
    passwordHash: '$2a$12$storedhash',
  };

  beforeEach(() => {
    findUnique.mockReset();
    create.mockReset();
    update.mockReset();
    outboxCreate.mockReset();
    outboxCreate.mockResolvedValue({});
    couponFindMany.mockReset();
    couponFindMany.mockResolvedValue([]);
    couponRedemptionCount.mockReset();
    couponRedemptionCount.mockResolvedValue(0);
    transaction.mockClear();
    sign.mockClear();
    verify.mockReset();
    bcryptMock.hash.mockReset();
    bcryptMock.compare.mockReset();
  });

  it('returns the user and a signed access token when the password matches', async () => {
    findUnique.mockResolvedValue(storedUser);
    bcryptMock.compare.mockResolvedValue(true);

    const result = await service.login('ann@example.com', 'correct-password');

    expect(findUnique).toHaveBeenCalledWith({ where: { email: 'ann@example.com' } });
    expect(bcryptMock.compare).toHaveBeenCalledWith('correct-password', '$2a$12$storedhash');
    expect(sign).toHaveBeenCalledWith({ sub: 'user-1', email: 'ann@example.com', role: 'CUSTOMER', tv: 0 });
    // Deep equality also proves the password hash never leaks into the response.
    expect(result).toEqual({
      user: { id: 'user-1', email: 'ann@example.com', name: 'Ann', role: 'CUSTOMER' },
      token: 'signed-jwt',
    });
  });

  it('rejects a wrong password with UnauthorizedException and issues no token', async () => {
    findUnique.mockResolvedValue(storedUser);
    bcryptMock.compare.mockResolvedValue(false);

    await expect(service.login('ann@example.com', 'wrong-password')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.login('ann@example.com', 'wrong-password')).rejects.toThrow('Invalid credentials');
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects an unknown email with the same UnauthorizedException and still pays the bcrypt cost', async () => {
    findUnique.mockResolvedValue(null);

    await expect(service.login('ghost@example.com', 'whatever123')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.login('ghost@example.com', 'whatever123')).rejects.toThrow('Invalid credentials');
    expect(sign).not.toHaveBeenCalled();
    // Timing side channel (F-33): the unknown-email path must still run a
    // bcrypt compare against a precomputed dummy hash at the same cost factor
    // (12 rounds) as real password hashes, so the response time does not
    // reveal whether the email is registered.
    expect(bcryptMock.compare).toHaveBeenCalledTimes(2);
    expect(bcryptMock.compare).toHaveBeenCalledWith('whatever123', expect.stringMatching(/^\$2[aby]\$12\$/));
  });

  it('rejects an unknown email even if the dummy compare were to match, and issues no token', async () => {
    // Fail-closed: the compare result is irrelevant when there is no user row -
    // a login for a missing account must never produce a token.
    findUnique.mockResolvedValue(null);
    bcryptMock.compare.mockResolvedValue(true);

    await expect(service.login('ghost@example.com', 'whatever123')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.login('ghost@example.com', 'whatever123')).rejects.toThrow('Invalid credentials');
    expect(sign).not.toHaveBeenCalled();
  });

  it('registers a new user with a bcrypt hash of 12 rounds, never stores plaintext, and queues the welcome event', async () => {
    findUnique.mockResolvedValue(null);
    bcryptMock.hash.mockResolvedValue('$2a$12$newhash');
    create.mockResolvedValue({ ...storedUser, passwordHash: '$2a$12$newhash' });

    const result = await service.register('ann@example.com', 'plaintext-password', 'Ann');

    expect(bcryptMock.hash).toHaveBeenCalledWith('plaintext-password', 12);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: { email: 'ann@example.com', passwordHash: '$2a$12$newhash', name: 'Ann', marketingEmail: false },
    });
    expect(JSON.stringify(create.mock.calls[0][0])).not.toContain('plaintext-password');
    expect(outboxCreate).toHaveBeenCalledWith({
      data: {
        type: 'USER_REGISTERED',
        payload: {
          userId: 'user-1',
          displayName: 'Ann',
          channels: ['inbox', 'email'],
        },
      },
    });
    expect(sign).toHaveBeenCalledWith({ sub: 'user-1', email: 'ann@example.com', role: 'CUSTOMER', tv: 0 });
    expect(result).toEqual({
      user: { id: 'user-1', email: 'ann@example.com', name: 'Ann', role: 'CUSTOMER' },
      token: 'signed-jwt',
    });
  });

  it('snapshots one active public welcome coupon into the registration event without personal coupons', async () => {
    findUnique.mockResolvedValue(null);
    bcryptMock.hash.mockResolvedValue('$2a$12$newhash');
    create.mockResolvedValue({ ...storedUser, passwordHash: '$2a$12$newhash' });
    couponFindMany.mockResolvedValue([
      {
        id: 'coupon-1',
        code: 'WELCOME500',
        name: 'Giảm 5 triệu cho đơn đầu tiên',
        description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
        discountType: 'FIXED',
        discountValue: 5_000_000n,
        maxDiscountVnd: null,
        minOrderVnd: 100_000_000n,
        endsAt: new Date('2030-01-01T00:00:00.000Z'),
        usageLimit: 1000,
      },
    ]);

    await service.register('ann@example.com', 'plaintext-password', 'Ann', true);

    expect(create).toHaveBeenCalledWith({
      data: { email: 'ann@example.com', passwordHash: '$2a$12$newhash', name: 'Ann', marketingEmail: true },
    });
    expect(couponFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'ACTIVE', assignedUserId: null }),
        take: 20,
      }),
    );
    expect(outboxCreate).toHaveBeenCalledWith({
      data: {
        type: 'USER_REGISTERED',
        payload: {
          userId: 'user-1',
          displayName: 'Ann',
          channels: ['inbox', 'email'],
          offer: {
            couponCode: 'WELCOME500',
            couponName: 'Giảm 5 triệu cho đơn đầu tiên',
            description: 'Áp dụng cho đơn hàng từ 100 triệu VND.',
            discountType: 'FIXED',
            discountValue: '5000000',
            maxDiscountVnd: null,
            minOrderVnd: '100000000',
            endsAt: '2030-01-01T00:00:00.000Z',
          },
        },
      },
    });
  });

  it('rejects a duplicate email registration with ConflictException before hashing or creating', async () => {
    findUnique.mockResolvedValue(storedUser);

    await expect(service.register('ann@example.com', 'whatever123', 'Ann')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.register('ann@example.com', 'whatever123', 'Ann')).rejects.toThrow('Email already registered');
    expect(bcryptMock.hash).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it('issues a short-lived password-reset token and queues an email-only outbox event for existing users', async () => {
    const originalOrigin = process.env.WEB_ORIGIN;
    process.env.WEB_ORIGIN = 'https://shop.example.vn, https://backup.example.vn';
    try {
      findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(storedUser);

      const unknown = await service.forgotPassword('ghost@example.com');
      expect(unknown).toEqual({ message: expect.any(String) });
      expect(sign).not.toHaveBeenCalled();
      expect(outboxCreate).not.toHaveBeenCalled();

      const known = await service.forgotPassword('ann@example.com');
      expect(sign).toHaveBeenCalledWith(
        {
          sub: 'user-1',
          email: 'ann@example.com',
          purpose: 'password-reset',
          pwdFp: storedUser.passwordHash.slice(-12),
        },
        { expiresIn: '15m' },
      );
      expect(known.message).toEqual(expect.any(String));
      expect(outboxCreate).toHaveBeenCalledWith({
        data: {
          type: 'PASSWORD_RESET',
          payload: {
            userId: 'user-1',
            resetUrl: 'https://shop.example.vn/login?resetToken=signed-jwt',
            channels: ['email'],
          },
        },
      });
    } finally {
      if (originalOrigin === undefined) delete process.env.WEB_ORIGIN;
      else process.env.WEB_ORIGIN = originalOrigin;
    }
  });

  it('normalizes email casing and whitespace across register, login, and forgotPassword', async () => {
    findUnique.mockResolvedValueOnce(null);
    bcryptMock.hash.mockResolvedValueOnce('$2a$12$newhash');
    create.mockResolvedValueOnce({ ...storedUser, passwordHash: '$2a$12$newhash' });

    await service.register('  Ann@Example.COM  ', 'plaintext-password', 'Ann');
    expect(findUnique).toHaveBeenCalledWith({ where: { email: 'ann@example.com' } });
    expect(create).toHaveBeenCalledWith({
      data: { email: 'ann@example.com', passwordHash: '$2a$12$newhash', name: 'Ann', marketingEmail: false },
    });

    findUnique.mockResolvedValueOnce(storedUser);
    bcryptMock.compare.mockResolvedValueOnce(true);
    await service.login('  ANN@EXAMPLE.COM ', 'correct-password');
    expect(findUnique).toHaveBeenLastCalledWith({ where: { email: 'ann@example.com' } });

    findUnique.mockResolvedValueOnce(null);
    await service.forgotPassword('  ANN@EXAMPLE.COM ');
    expect(findUnique).toHaveBeenLastCalledWith({ where: { email: 'ann@example.com' } });
  });

  it.each(['production', 'staging', undefined] as const)(
    'never returns the reset token when NODE_ENV is %s while still queueing the email',
    async (nodeEnv) => {
      const originalNodeEnv = process.env.NODE_ENV;
      if (nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = nodeEnv;
      try {
        findUnique.mockResolvedValue(storedUser);

        const result = await service.forgotPassword('ann@example.com');

        expect(result).toEqual({ message: expect.any(String) });
        expect((result as { resetToken?: string }).resetToken).toBeUndefined();
        expect(outboxCreate).toHaveBeenCalledWith(
          expect.objectContaining({ data: expect.objectContaining({ type: 'PASSWORD_RESET' }) }),
        );
      } finally {
        if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = originalNodeEnv;
      }
    },
  );

  it('resets the password, revokes existing tokens, and rejects stale reset tokens', async () => {
    verify.mockReturnValueOnce({
      sub: 'user-1',
      purpose: 'password-reset',
      pwdFp: storedUser.passwordHash.slice(-12),
    });
    findUnique.mockResolvedValueOnce(storedUser);
    bcryptMock.hash.mockResolvedValueOnce('$2a$12$updatedhash');
    update.mockResolvedValueOnce({ ...storedUser, passwordHash: '$2a$12$updatedhash' });

    await expect(service.resetPassword('valid-reset-token', 'new-password-123')).resolves.toEqual({
      message: 'Password updated successfully',
    });
    expect(bcryptMock.hash).toHaveBeenCalledWith('new-password-123', 12);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { passwordHash: '$2a$12$updatedhash', tokenVersion: { increment: 1 } },
    });

    verify.mockReturnValueOnce({
      sub: 'user-1',
      purpose: 'password-reset',
      pwdFp: storedUser.passwordHash.slice(-12),
    });
    findUnique.mockResolvedValueOnce({ ...storedUser, passwordHash: '$2a$12$updatedhash' });
    await expect(service.resetPassword('reused-token', 'another-pass-123')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a reset token with a wrong purpose or expired/invalid signature', async () => {
    verify.mockReturnValueOnce({ sub: 'user-1', purpose: 'other', pwdFp: 'x' });
    await expect(service.resetPassword('bad-purpose-token', 'new-password-123')).rejects.toBeInstanceOf(BadRequestException);

    verify.mockImplementationOnce(() => {
      throw new Error('jwt expired');
    });
    await expect(service.resetPassword('expired-token', 'new-password-123')).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });

  it('me returns the DB role for the guarded user without any password field', async () => {
    findUnique.mockResolvedValue({ id: 'user-1', email: 'ann@example.com', name: 'Ann', role: 'ADMIN', dealerId: null });
    await expect(service.me('user-1')).resolves.toEqual({
      id: 'user-1',
      email: 'ann@example.com',
      name: 'Ann',
      role: 'ADMIN',
      dealerId: null,
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { id: true, email: true, name: true, role: true, dealerId: true },
    });
  });

  it('logout increments tokenVersion so every previously issued token is rejected', async () => {
    update.mockResolvedValueOnce({ ...storedUser, tokenVersion: 1 });

    await expect(service.logout('user-1')).resolves.toEqual({ message: 'Logged out successfully' });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { tokenVersion: { increment: 1 } },
    });
  });
});
