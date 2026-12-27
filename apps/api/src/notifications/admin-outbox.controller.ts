import { Controller, ForbiddenException, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminOutboxController {
  constructor(private readonly notifications: NotificationsService, private readonly prisma: PrismaService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('outbox')  list(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    // Read model only: the raw payload of a PASSWORD_RESET event carries the
    // signed reset link (a live 15-minute bearer token), so it must never leave
    // this endpoint. The ops console renders id/type/status/attempts and the
    // two timestamps; the payload is not part of any consumer's contract.
    return this.prisma.outboxEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: { id: true, type: true, status: true, attempts: true, createdAt: true, processedAt: true },
    });
  }

  @Post('outbox/dispatch')  dispatch(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.notifications.dispatch();
  }
}
