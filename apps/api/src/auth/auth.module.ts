import { Module } from '@nestjs/common';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PrismaService } from '../prisma/prisma.service';

@Module({
  imports: [
    JwtModule.register({
      secret: process.env.JWT_SECRET ?? 'dev-secret',
      // Short-lived access tokens; logout and password reset revoke them
      // immediately through the per-user tokenVersion claim checked by AuthGuard.
      signOptions: {
        expiresIn: (process.env.JWT_EXPIRES_IN ?? '12h') as JwtSignOptions['expiresIn'],
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PrismaService],
  // PrismaService is exported so AuthGuard resolves in every module that
  // imports AuthModule for @UseGuards(AuthGuard).
  exports: [AuthService, JwtModule, PrismaService],
})
export class AuthModule {}
