import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, ValidateIf } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NOTIFICATION_ERRORS } from './notifications.constants';

export class UpdateNotificationPreferencesDto {
  /**
   * Strict boolean contract: missing, string, numeric or null values are
   * rejected with the machine-prefixed NOTIFICATION_PREFERENCE_INVALID error.
   */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean({ message: NOTIFICATION_ERRORS.preferenceInvalid })
  priceAlertEmail?: boolean;

  /** Opt-in for promotional occasion emails; defaults OFF on the user row. */
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean({ message: NOTIFICATION_ERRORS.preferenceInvalid })
  marketingEmail?: boolean;
}

export type NotificationPreferencesUpdate = {
  priceAlertEmail?: boolean;
  marketingEmail?: boolean;
};

const PREFERENCE_KEYS = new Set(['priceAlertEmail', 'marketingEmail']);

/**
 * Parses a preference body defensively at the controller boundary as well as
 * through the global ValidationPipe, so direct unit calls and non-HTTP callers
 * receive the same machine-prefixed 400 instead of silently coercing truthy
 * values. At least one own preference boolean is required; unknown keys and
 * non-boolean values are rejected.
 */
export function parseNotificationPreferences(input: unknown): NotificationPreferencesUpdate {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(NOTIFICATION_ERRORS.preferenceInvalid);
  }
  const body = input as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((key) => !PREFERENCE_KEYS.has(key))) {
    throw new BadRequestException(NOTIFICATION_ERRORS.preferenceInvalid);
  }
  const update: NotificationPreferencesUpdate = {};
  for (const key of keys) {
    const value = body[key];
    if (typeof value !== 'boolean') throw new BadRequestException(NOTIFICATION_ERRORS.preferenceInvalid);
    if (key === 'priceAlertEmail') update.priceAlertEmail = value;
    else update.marketingEmail = value;
  }
  return update;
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
      select: { priceAlertEmail: true, marketingEmail: true },
    });
    return { priceAlertEmail: owner.priceAlertEmail, marketingEmail: owner.marketingEmail };
  }

  @Put('me/notification-preferences')
  @UseGuards(AuthGuard)
  async update(@CurrentUser() user: { sub: string }, @Body() dto: UpdateNotificationPreferencesDto) {
    const data = parseNotificationPreferences(dto);
    const updated = await this.prisma.user.update({
      where: { id: user.sub },
      data,
      select: { priceAlertEmail: true, marketingEmail: true },
    });
    return { priceAlertEmail: updated.priceAlertEmail, marketingEmail: updated.marketingEmail };
  }
}
