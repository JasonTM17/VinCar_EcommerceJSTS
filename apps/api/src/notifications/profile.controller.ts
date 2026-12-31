import { BadRequestException, Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

export const PROFILE_ERRORS = {
  birthdayInvalid: 'PROFILE_BIRTHDAY_INVALID: Ngày sinh phải có định dạng YYYY-MM-DD hợp lệ và không ở tương lai.',
} as const;

export type ParsedDateOfBirth = Date | null;

/**
 * Strict date-of-birth parser shared by the profile endpoint. Dates are stored
 * as UTC midnight for a calendar date (YYYY-MM-DD) so month/day matching does
 * not shift with server timezone; null clears the value.
 */
export function parseDateOfBirthInput(input: unknown, now: Date = new Date()): ParsedDateOfBirth {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  }
  const body = input as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'dateOfBirth' || !Object.prototype.hasOwnProperty.call(body, 'dateOfBirth')) {
    throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  }
  const value = body.dateOfBirth;
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 9999) throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  }
  const todayVietnam = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const todayUtc = Date.UTC(todayVietnam.getUTCFullYear(), todayVietnam.getUTCMonth(), todayVietnam.getUTCDate());
  if (parsed.getTime() > todayUtc) throw new BadRequestException(PROFILE_ERRORS.birthdayInvalid);
  return parsed;
}

function formatDateOfBirth(value: Date | null): string | null {
  if (!value) return null;
  const year = String(value.getUTCFullYear()).padStart(4, '0');
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Owner-scoped profile fields used for birthday offers. */
@Controller()
export class ProfileController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me/profile')
  @UseGuards(AuthGuard)
  async get(@CurrentUser() user: { sub: string }) {
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.sub },
      select: { name: true, email: true, dateOfBirth: true },
    });
    return {
      name: owner.name,
      email: owner.email,
      dateOfBirth: formatDateOfBirth(owner.dateOfBirth),
    };
  }

  @Put('me/profile')
  @UseGuards(AuthGuard)
  async update(@CurrentUser() user: { sub: string }, @Body() dto: Record<string, unknown>) {
    const dateOfBirth = parseDateOfBirthInput(dto);
    const updated = await this.prisma.user.update({
      where: { id: user.sub },
      data: { dateOfBirth },
      select: { name: true, email: true, dateOfBirth: true },
    });
    return {
      name: updated.name,
      email: updated.email,
      dateOfBirth: formatDateOfBirth(updated.dateOfBirth),
    };
  }
}
