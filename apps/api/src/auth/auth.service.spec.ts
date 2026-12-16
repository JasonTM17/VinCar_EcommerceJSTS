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
  const prisma = { user: { findUnique, create, update } } as unknown as PrismaService;
  const sign = jest.fn().mockReturnValue('signed-jwt');
  const verify = jest.fn();
  const service = new AuthService(prisma, { sign, verify } as unknown as JwtService);

  const bcryptMock = bcrypt as unknown as { hash: jest.Mock; compare: jest.Mock };

  const storedUser = {
    id: 'user-1',
    email: 'ann@example.com',
    name: 'Ann',
    role: 'CUSTOMER',
    passwordHash: '$2a$12$storedhash',
  };

  beforeEach(() => {
    findUnique.mockReset();
    create.mockReset();
    update.mockReset();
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
    expect(sign).toHaveBeenCalledWith({ sub: 'user-1', email: 'ann@example.com', role: 'CUSTOMER' });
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

  it('issues a short-lived password-reset token for an existing user without leaking unknown emails', async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(storedUser);

    const unknown = await service.forgotPassword('ghost@example.com');
    expect(unknown).toEqual({ message: expect.any(String) });
    expect(sign).not.toHaveBeenCalled();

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
  });

  it('resets the password when the reset token and fingerprint match, and rejects stale tokens', async () => {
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
      data: { passwordHash: '$2a$12$updatedhash' },
    });

    verify.mockReturnValueOnce({
      sub: 'user-1',
      purpose: 'password-reset',
      pwdFp: storedUser.passwordHash.slice(-12),
    });
    findUnique.mockResolvedValueOnce({ ...storedUser, passwordHash: '$2a$12$updatedhash' });
    await expect(service.resetPassword('reused-token', 'another-pass-123')).rejects.toBeInstanceOf(BadRequestException);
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
    // Fail-closed: the compare result is irrelevant when there is no user row —
    // a login for a missing account must never produce a token.
    findUnique.mockResolvedValue(null);
    bcryptMock.compare.mockResolvedValue(true);

    await expect(service.login('ghost@example.com', 'whatever123')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.login('ghost@example.com', 'whatever123')).rejects.toThrow('Invalid credentials');
    expect(sign).not.toHaveBeenCalled();
  });

  it('issues a short-lived password-reset token for an existing user without leaking unknown emails', async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(storedUser);

    const unknown = await service.forgotPassword('ghost@example.com');
    expect(unknown).toEqual({ message: expect.any(String) });
    expect(sign).not.toHaveBeenCalled();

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
  });

  it('resets the password when the reset token and fingerprint match, and rejects stale tokens', async () => {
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
      data: { passwordHash: '$2a$12$updatedhash' },
    });

    verify.mockReturnValueOnce({
      sub: 'user-1',
      purpose: 'password-reset',
      pwdFp: storedUser.passwordHash.slice(-12),
    });
    findUnique.mockResolvedValueOnce({ ...storedUser, passwordHash: '$2a$12$updatedhash' });
    await expect(service.resetPassword('reused-token', 'another-pass-123')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('registers a new user with a bcrypt hash of 12 rounds and never stores plaintext', async () => {
    findUnique.mockResolvedValue(null);
    bcryptMock.hash.mockResolvedValue('$2a$12$newhash');
    create.mockResolvedValue({ ...storedUser, passwordHash: '$2a$12$newhash' });

    const result = await service.register('ann@example.com', 'plaintext-password', 'Ann');

    expect(bcryptMock.hash).toHaveBeenCalledWith('plaintext-password', 12);
    expect(create).toHaveBeenCalledWith({
      data: { email: 'ann@example.com', passwordHash: '$2a$12$newhash', name: 'Ann' },
    });
    expect(JSON.stringify(create.mock.calls[0][0])).not.toContain('plaintext-password');
    expect(sign).toHaveBeenCalledWith({ sub: 'user-1', email: 'ann@example.com', role: 'CUSTOMER' });
    expect(result).toEqual({
      user: { id: 'user-1', email: 'ann@example.com', name: 'Ann', role: 'CUSTOMER' },
      token: 'signed-jwt',
    });
  });

  it('rejects a duplicate email registration with ConflictException before hashing or creating', async () => {
    findUnique.mockResolvedValue(storedUser);

    await expect(service.register('ann@example.com', 'whatever123', 'Ann')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.register('ann@example.com', 'whatever123', 'Ann')).rejects.toThrow('Email already registered');
    expect(bcryptMock.hash).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it('issues a short-lived password-reset token for an existing user without leaking unknown emails', async () => {
    findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(storedUser);

    const unknown = await service.forgotPassword('ghost@example.com');
    expect(unknown).toEqual({ message: expect.any(String) });
    expect(sign).not.toHaveBeenCalled();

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
  });

  it('resets the password when the reset token and fingerprint match, and rejects stale tokens', async () => {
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
      data: { passwordHash: '$2a$12$updatedhash' },
    });

    verify.mockReturnValueOnce({
      sub: 'user-1',
      purpose: 'password-reset',
      pwdFp: storedUser.passwordHash.slice(-12),
    });
    findUnique.mockResolvedValueOnce({ ...storedUser, passwordHash: '$2a$12$updatedhash' });
    await expect(service.resetPassword('reused-token', 'another-pass-123')).rejects.toBeInstanceOf(BadRequestException);
  });

  // SKIPPED CASES FROM THE BRIEF — refresh-token rotation does not exist:
  // AuthService issues a single long-lived JWT (7d per auth.module.ts
  // signOptions) on login/register and stores no refresh token server-side
  // (no prisma model is touched beyond `user`). There is no refresh endpoint,
  // no rotation, and no revocation to test. Cases like "refresh with a valid
  // stored token rotates it" intentionally omitted rather than invented.
});
