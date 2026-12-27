import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SERVICE_APPOINTMENT_STATUSES, type ServiceAppointmentStatus } from './dto';
import type { AuthUser } from './service-booking.service';
import {
  AdminServiceOpsService,
  SERVICE_OPS_BOOKINGS_DEFAULT_LIMIT,
  SERVICE_OPS_BOOKINGS_MAX_LIMIT,
  SERVICE_OPS_DEFAULT_DAYS,
  SERVICE_OPS_MAX_DAYS,
  SERVICE_OPS_MAX_PAGE,
  SERVICE_OPS_MIN_DAYS,
} from './admin-service-ops.service';

const DAYS_ERROR = `days must be an integer between ${SERVICE_OPS_MIN_DAYS} and ${SERVICE_OPS_MAX_DAYS}`;
const DEALER_ID_ERROR = 'dealerId must be a string of at most 64 characters';
const STATUS_ERROR = `status must be one of: ${SERVICE_APPOINTMENT_STATUSES.join(', ')}`;
const PAGE_ERROR = `page must be an integer between 1 and ${SERVICE_OPS_MAX_PAGE}`;
const LIMIT_ERROR = `limit must be an integer between 1 and ${SERVICE_OPS_BOOKINGS_MAX_LIMIT}`;

/** Staff cancellation always carries the operator's reason (3-200 chars). */
export class CancelServiceBookingDto {
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  reason!: string;
}

export function parseServiceOpsDays(raw: unknown): number {
  if (raw === undefined) return SERVICE_OPS_DEFAULT_DAYS;
  if (typeof raw !== 'string') throw new BadRequestException(DAYS_ERROR);
  const trimmed = raw.trim();
  if (trimmed === '') return SERVICE_OPS_DEFAULT_DAYS;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(DAYS_ERROR);
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < SERVICE_OPS_MIN_DAYS || value > SERVICE_OPS_MAX_DAYS) {
    throw new BadRequestException(DAYS_ERROR);
  }
  return value;
}

export function parseServiceOpsDealerId(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadRequestException(DEALER_ID_ERROR);
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 64) throw new BadRequestException(DEALER_ID_ERROR);
  return trimmed;
}

export function parseServiceOpsStatus(raw: unknown): ServiceAppointmentStatus | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadRequestException(STATUS_ERROR);
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!(SERVICE_APPOINTMENT_STATUSES as readonly string[]).includes(trimmed)) {
    throw new BadRequestException(STATUS_ERROR);
  }
  return trimmed as ServiceAppointmentStatus;
}

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number, error: string): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string') throw new BadRequestException(error);
  const trimmed = raw.trim();
  if (trimmed === '') return fallback;
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(error);
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new BadRequestException(error);
  return value;
}

export function parseServiceOpsPage(raw: unknown): number {
  return parseBoundedInt(raw, 1, 1, SERVICE_OPS_MAX_PAGE, PAGE_ERROR);
}

export function parseServiceOpsLimit(raw: unknown): number {
  return parseBoundedInt(raw, SERVICE_OPS_BOOKINGS_DEFAULT_LIMIT, 1, SERVICE_OPS_BOOKINGS_MAX_LIMIT, LIMIT_ERROR);
}

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminServiceOpsController {
  constructor(private readonly ops: AdminServiceOpsService) {}

  private requireAdmin(user: { role?: string } | null | undefined) {
    if (!user || user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Cross-dealer after-sales control tower (scheduledAt window `[now - days, now]`). */
  @Get('service/overview')
  overview(@CurrentUser() user: { role: string }, @Query('days') days?: string, @Query('dealerId') dealerId?: string) {
    this.requireAdmin(user);
    return this.ops.overview({
      days: parseServiceOpsDays(days),
      dealerId: parseServiceOpsDealerId(dealerId),
    });
  }

  /** Paginated platform-wide appointment list, most recent scheduled first. */
  @Get('service/bookings')
  bookings(
    @CurrentUser() user: { role: string },
    @Query('status') status?: string,
    @Query('dealerId') dealerId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.ops.listBookings({
      status: parseServiceOpsStatus(status),
      dealerId: parseServiceOpsDealerId(dealerId),
      page: parseServiceOpsPage(page),
      limit: parseServiceOpsLimit(limit),
    });
  }

  @Patch('service-bookings/:id/confirm')
  confirm(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.ops.confirm(user, id);
  }

  @Patch('service-bookings/:id/start')
  start(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.ops.start(user, id);
  }

  @Patch('service-bookings/:id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.ops.complete(user, id);
  }

  /** Cancels any BOOKED/CONFIRMED appointment, releases the slot seat and notifies the customer. */
  @Patch('service-bookings/:id/cancel')
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CancelServiceBookingDto) {
    this.requireAdmin(user);
    return this.ops.cancel(user, id, dto.reason);
  }
}
