import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsBoolean, IsEmail, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';

export class RegisterDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(256)
  password!: string;

  @IsString()
  @MaxLength(120)
  name!: string;

  /** Optional explicit opt-in for promotional occasion emails (default OFF). */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  marketingEmail?: boolean;
}

export class LoginDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(256)
  password!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(16)
  @MaxLength(1024)
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(256)
  newPassword!: string;
}

function parseAuthRateLimit(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return 60;
  return Math.min(parsed, 600);
}

const AUTH_RATE_LIMIT = parseAuthRateLimit(process.env.AUTH_RATE_LIMIT);

@Controller('auth')
@Throttle({ default: { limit: AUTH_RATE_LIMIT, ttl: 60_000 } })
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto.email, dto.password, dto.name, dto.marketingEmail ?? false); }
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto.email, dto.password); }
  @Post('forgot-password') forgotPassword(@Body() dto: ForgotPasswordDto) { return this.auth.forgotPassword(dto.email); }
  @Post('reset-password') resetPassword(@Body() dto: ResetPasswordDto) { return this.auth.resetPassword(dto.token, dto.newPassword); }
  @Post('logout') @UseGuards(AuthGuard) logout(@CurrentUser() user: { sub: string }) { return this.auth.logout(user.sub); }

  /** Server-verified identity (role/dealer from DB) for the admin shell gate. */
  @Get('me') @UseGuards(AuthGuard) me(@CurrentUser() user: { sub: string }) { return this.auth.me(user.sub); }
}
