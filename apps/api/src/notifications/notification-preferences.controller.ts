import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NOTIFICATION_ERRORS } from './notifications.constants';

export class UpdateNotificationPreferencesDto {
  /**
   * Strict boolean contract: missing, string, numeric or null values are
   * rejected with the machine-prefixed NOTIFICATION_PREFERENCE_INVALID error.
   */
  @IsBoolean({ message: NOTIFICATION_ERRORS.preferenceInvalid })
  priceAlertEmail!: boolean;
}

/**
 * Parses the preference body defensively at the controller boundary as well as
 * through the global ValidationPipe, so direct unit calls and non-HTTP callers
 * receive the same machine-prefixed 400 instead of silently coercing truthy
 * values. Only an own `priceAlertEmail` boolean is accepted.
 */
export function parsePriceAlertEmail(input: unknown): boolean {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(NOTIFICATION_ERRORS.preferenceInvalid);
  }
  const body = input as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(body, 'priceAlertEmail') || typeof body.priceAlertEmail !== 'boolean') {
    throw new BadRequestException(NOTIFICATION_ERRORS.preferenceInvalid);
  }
  return body.priceAlertEmail;
}

/**
 * Owner-scoped notification preferences. Both handlers require AuthGuard and
 * always address the user id carried in the verified JWT (`user.sub`), never a
 * caller-supplied id. Reading a missing user surfaces Nest's not-found error;
 * AuthGuard already guarantees the authenticated row exists.
 */
@Controller()
export class NotificationPreferencesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me/notification-preferences')
  @UseGuards(AuthGuard)
  async get(@CurrentUser() user: { sub: string }) {
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.sub },
      select: { priceAlertEmail: true },
    });
    return { priceAlertEmail: owner.priceAlertEmail };
  }

  @Put('me/notification-preferences')
  @UseGuards(AuthGuard)
  async update(@CurrentUser() user: { sub: string }, @Body() dto: UpdateNotificationPreferencesDto) {
    const priceAlertEmail = parsePriceAlertEmail(dto);
    const updated = await this.prisma.user.update({
      where: { id: user.sub },
      data: { priceAlertEmail },
      select: { priceAlertEmail: true },
    });
    return { priceAlertEmail: updated.priceAlertEmail };
  }
}
