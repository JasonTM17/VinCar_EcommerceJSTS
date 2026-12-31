import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AdminEmailService } from './admin-email.service';

export class PreviewEmailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  type!: string;
}

export class TestSendEmailDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  type!: string;

  @IsEmail()
  @MaxLength(320)
  to!: string;
}

/**
 * Admin email center. Class-level AuthGuard + RolesGuard + ADMIN role follows
 * the declarative authorization contract; requireAdmin is defense in depth.
 */
@Controller('admin/emails')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminEmailController {
  constructor(private readonly emailCenter: AdminEmailService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('templates')
  listTemplates(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.emailCenter.listTemplates();
  }

  @Post('preview')
  preview(@CurrentUser() user: { role: string }, @Body() dto: PreviewEmailDto) {
    this.requireAdmin(user);
    return this.emailCenter.preview(dto.type);
  }

  @Post('test-send')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  testSend(@CurrentUser() user: { sub: string; role: string }, @Body() dto: TestSendEmailDto) {
    this.requireAdmin(user);
    return this.emailCenter.testSend(user.sub, dto.type, dto.to);
  }

  @Get('outbox')
  listOutbox(
    @CurrentUser() user: { role: string },
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.emailCenter.listOutbox({ status, type, page, limit });
  }

  @Post('outbox/retry-failed')
  retryAllFailed(@CurrentUser() user: { sub: string; role: string }) {
    this.requireAdmin(user);
    return this.emailCenter.retryAllFailed(user.sub);
  }

  @Post('outbox/:id/retry')
  retryOutbox(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.emailCenter.retryOutbox(user.sub, id);
  }

  @Get('analytics')
  analytics(@CurrentUser() user: { role: string }, @Query('days') days?: string) {
    this.requireAdmin(user);
    return this.emailCenter.analytics(days);
  }
}
