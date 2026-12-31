import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { findActivePublicCoupon } from '@autonova/outbox';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { isDevOrTestEnv } from '../common/env';
// Precomputed bcrypt hash (12 rounds, the same cost factor as registered
// passwords) of a random plaintext that is not recorded anywhere. The login
// path compares against it when the email is unknown so both rejection paths
// pay the same bcrypt cost and the response timing does not reveal whether
// an email is registered (F-33). The compare result is never trusted on its
// own: a missing user row always rejects.
const DUMMY_HASH = '$2b$12$L3iPu43loXZJCzhLJv9twOq6PWMeN5f9OVTk3.NfmfnhQDOa6KTQy';
const FORGOT_PASSWORD_MESSAGE = 'Nếu email đã đăng ký, liên kết đặt lại mật khẩu đã được gửi tới hộp thư của bạn.';
const DEFAULT_WEB_ORIGIN = 'https://lacviet-ev.vercel.app';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  /**
   * Fresh identity for the admin shell: role comes from the database row the
   * guard already re-read, never from a client-editable localStorage value.
   */
  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, dealerId: true },
    });
    if (!user) throw new UnauthorizedException('AUTH_USER_NOT_FOUND: Tài khoản không còn tồn tại.');
    return user;
  }
  async register(email: string, password: string, name: string, marketingEmail = false) {
    const normalizedEmail = email.trim().toLowerCase();
    const exists = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (exists) throw new ConflictException('Email already registered');
    const hash = await bcrypt.hash(password, 12);
    // Creating the account and queueing the welcome notification/email share one
    // transaction, so a committed account always has its outbox event (and a
    // failed outbox write cannot leave an account without one).
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { email: normalizedEmail, passwordHash: hash, name, marketingEmail },
      });
      const offer = await findActivePublicCoupon(tx, new Date());
      const payload: Prisma.InputJsonObject = {
        userId: created.id,
        displayName: created.name,
        channels: ['inbox', 'email'],
        ...(offer
          ? {
              offer: {
                couponCode: offer.couponCode,
                couponName: offer.couponName,
                description: offer.description,
                discountType: offer.discountType,
                discountValue: offer.discountValue,
                maxDiscountVnd: offer.maxDiscountVnd,
                minOrderVnd: offer.minOrderVnd,
                endsAt: offer.endsAt,
              },
            }
          : {}),
      };
      await tx.outboxEvent.create({ data: { type: 'USER_REGISTERED', payload } });
      return created;
    });
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, token: this.sign(user) };
  }
  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    const passwordMatches = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !passwordMatches) throw new UnauthorizedException('Invalid credentials');
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, token: this.sign(user) };
  }

  async forgotPassword(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      return { message: FORGOT_PASSWORD_MESSAGE };
    }
    const resetToken = this.jwt.sign(
      {
        sub: user.id,
        email: user.email,
        purpose: 'password-reset',
        pwdFp: user.passwordHash.slice(-12),
      },
      { expiresIn: '15m' },
    );
    // Email-only outbox event: the worker renders the reset link and sends it
    // to the address on file. The link is never returned in production.
    await this.prisma.outboxEvent.create({
      data: {
        type: 'PASSWORD_RESET',
        payload: {
          userId: user.id,
          resetUrl: this.resetUrl(resetToken),
          channels: ['email'],
        },
      },
    });
    return {
      message: FORGOT_PASSWORD_MESSAGE,
      ...(isDevOrTestEnv(process.env.NODE_ENV) ? { resetToken } : {}),
    };
  }

  async resetPassword(token: string, newPassword: string) {
    let payload: { sub?: string; purpose?: string; pwdFp?: string };
    try {
      payload = this.jwt.verify<{ sub?: string; purpose?: string; pwdFp?: string }>(token);
    } catch {
      throw new BadRequestException('Invalid or expired reset token');
    }
    if (payload.purpose !== 'password-reset' || !payload.sub || !payload.pwdFp) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.passwordHash.slice(-12) !== payload.pwdFp) {
      throw new BadRequestException('Invalid or expired reset token');
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    // Bumping tokenVersion revokes every existing access token for this user
    // in the same write that rotates the password.
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    return { message: 'Password updated successfully' };
  }

  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
    });
    return { message: 'Logged out successfully' };
  }

  /** First configured storefront origin; the reset link must point at the web app. */
  private resetUrl(token: string): string {
    const origin =
      (process.env.WEB_ORIGIN ?? '')
        .split(',')
        .map((value) => value.trim())
        .find(Boolean) ?? DEFAULT_WEB_ORIGIN;
    return `${origin.replace(/\/+$/, '')}/login?resetToken=${encodeURIComponent(token)}`;
  }

  private sign(user: { id: string; email: string; role: string; tokenVersion?: number }) {
    return this.jwt.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
      tv: user.tokenVersion ?? 0,
    });
  }
}
