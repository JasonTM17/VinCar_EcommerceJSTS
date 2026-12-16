import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
// Precomputed bcrypt hash (12 rounds, the same cost factor as registered
// passwords) of a random plaintext that is not recorded anywhere. The login
// path compares against it when the email is unknown so both rejection paths
// pay the same bcrypt cost and the response timing does not reveal whether
// an email is registered (F-33). The compare result is never trusted on its
// own: a missing user row always rejects.
const DUMMY_HASH = '$2b$12$L3iPu43loXZJCzhLJv9twOq6PWMeN5f9OVTk3.NfmfnhQDOa6KTQy';
const FORGOT_PASSWORD_MESSAGE = 'Nếu email đã đăng ký, mã đặt lại mật khẩu đã được tạo.';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}
  async register(email: string, password: string, name: string) {
    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException('Email already registered');
    const hash = await bcrypt.hash(password, 12);
    const user = await this.prisma.user.create({ data: { email, passwordHash: hash, name } });
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, token: this.sign(user) };
  }
  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const passwordMatches = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !passwordMatches) throw new UnauthorizedException('Invalid credentials');
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role }, token: this.sign(user) };
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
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
    return {
      message: FORGOT_PASSWORD_MESSAGE,
      ...(process.env.NODE_ENV !== 'production' ? { resetToken } : {}),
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
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    return { message: 'Password updated successfully' };
  }

  private sign(user: { id: string; email: string; role: string }) {
    return this.jwt.sign({ sub: user.id, email: user.email, role: user.role });
  }
}
