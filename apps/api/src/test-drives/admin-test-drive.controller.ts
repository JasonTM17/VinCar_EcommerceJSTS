import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import {
  ADMIN_TEST_DRIVE_BOOKINGS_DEFAULT_LIMIT,
  ADMIN_TEST_DRIVE_BOOKINGS_MAX_LIMIT,
  ADMIN_TEST_DRIVE_DEFAULT_CONVERSION_WINDOW_DAYS,
  ADMIN_TEST_DRIVE_DEFAULT_DAYS,
  ADMIN_TEST_DRIVE_MAX_CONVERSION_WINDOW_DAYS,
  ADMIN_TEST_DRIVE_MAX_DAYS,
  ADMIN_TEST_DRIVE_MAX_PAGE,
  ADMIN_TEST_DRIVE_MIN_CONVERSION_WINDOW_DAYS,
  ADMIN_TEST_DRIVE_MIN_DAYS,
  AdminTestDriveService,
  TEST_DRIVE_STATUSES,
  buildTestDrivePerformanceCsv,
  type TestDriveStatus,
} from './admin-test-drive.service';

const DAYS_ERROR = `days must be an integer between ${ADMIN_TEST_DRIVE_MIN_DAYS} and ${ADMIN_TEST_DRIVE_MAX_DAYS}`;
const CONVERSION_WINDOW_ERROR = `conversionWindowDays must be an integer between ${ADMIN_TEST_DRIVE_MIN_CONVERSION_WINDOW_DAYS} and ${ADMIN_TEST_DRIVE_MAX_CONVERSION_WINDOW_DAYS}`;
const DEALER_ID_ERROR = 'dealerId must be a string of at most 64 characters';
const STATUS_ERROR = `status must be one of: ${TEST_DRIVE_STATUSES.join(', ')}`;
const PAGE_ERROR = `page must be an integer between 1 and ${ADMIN_TEST_DRIVE_MAX_PAGE}`;
const LIMIT_ERROR = `limit must be an integer between 1 and ${ADMIN_TEST_DRIVE_BOOKINGS_MAX_LIMIT}`;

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

export function parseAdminTestDriveDays(raw: unknown): number {
  return parseBoundedInt(
    raw,
    ADMIN_TEST_DRIVE_DEFAULT_DAYS,
    ADMIN_TEST_DRIVE_MIN_DAYS,
    ADMIN_TEST_DRIVE_MAX_DAYS,
    DAYS_ERROR,
  );
}

export function parseAdminTestDriveConversionWindowDays(raw: unknown): number {
  return parseBoundedInt(
    raw,
    ADMIN_TEST_DRIVE_DEFAULT_CONVERSION_WINDOW_DAYS,
    ADMIN_TEST_DRIVE_MIN_CONVERSION_WINDOW_DAYS,
    ADMIN_TEST_DRIVE_MAX_CONVERSION_WINDOW_DAYS,
    CONVERSION_WINDOW_ERROR,
  );
}

export function parseAdminTestDriveDealerId(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadRequestException(DEALER_ID_ERROR);
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > 64) throw new BadRequestException(DEALER_ID_ERROR);
  return trimmed;
}

export function parseAdminTestDriveStatus(raw: unknown): TestDriveStatus | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadRequestException(STATUS_ERROR);
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!(TEST_DRIVE_STATUSES as readonly string[]).includes(trimmed)) {
    throw new BadRequestException(STATUS_ERROR);
  }
  return trimmed as TestDriveStatus;
}

export function parseAdminTestDrivePage(raw: unknown): number {
  return parseBoundedInt(raw, 1, 1, ADMIN_TEST_DRIVE_MAX_PAGE, PAGE_ERROR);
}

export function parseAdminTestDriveLimit(raw: unknown): number {
  return parseBoundedInt(
    raw,
    ADMIN_TEST_DRIVE_BOOKINGS_DEFAULT_LIMIT,
    1,
    ADMIN_TEST_DRIVE_BOOKINGS_MAX_LIMIT,
    LIMIT_ERROR,
  );
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminTestDriveController {
  constructor(private readonly adminTestDrives: AdminTestDriveService) {}

  private requireAdmin(user: { role?: string } | null | undefined) {
    if (!user || user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Cross-dealer test-drive operations & lead conversion console. */
  @Get('admin/test-drives/overview')
  overview(
    @CurrentUser() user: { role: string },
    @Query('days') days?: string,
    @Query('dealerId') dealerId?: string,
    @Query('conversionWindowDays') conversionWindowDays?: string,
  ) {
    this.requireAdmin(user);
    return this.adminTestDrives.overview({
      days: parseAdminTestDriveDays(days),
      dealerId: parseAdminTestDriveDealerId(dealerId),
      conversionWindowDays: parseAdminTestDriveConversionWindowDays(conversionWindowDays),
    });
  }

  /** Paginated platform-wide test-drive booking list, most recent created first. */
  @Get('admin/test-drives/bookings')
  bookings(
    @CurrentUser() user: { role: string },
    @Query('status') status?: string,
    @Query('dealerId') dealerId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.adminTestDrives.listBookings({
      status: parseAdminTestDriveStatus(status),
      dealerId: parseAdminTestDriveDealerId(dealerId),
      page: parseAdminTestDrivePage(page),
      limit: parseAdminTestDriveLimit(limit),
    });
  }

  /** Staff marks a CONFIRMED booking as COMPLETED (atomic + audited + notified). */
  @Patch('admin/test-drives/bookings/:id/complete')
  complete(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.adminTestDrives.complete(user.sub, id);
  }

  /** Staff marks a CONFIRMED booking as NO_SHOW (atomic + audited + notified). */
  @Patch('admin/test-drives/bookings/:id/no-show')
  noShow(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.adminTestDrives.markNoShow(user.sub, id);
  }

  /** Authorized sectioned CSV export using the same validation as the JSON overview. */
  @Get('admin/reports/test-drive-performance.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="test-drive-performance.csv"')
  async performanceCsv(
    @CurrentUser() user: { role: string },
    @Query('days') days?: string,
    @Query('dealerId') dealerId?: string,
    @Query('conversionWindowDays') conversionWindowDays?: string,
  ) {
    this.requireAdmin(user);
    const report = await this.adminTestDrives.overview({
      days: parseAdminTestDriveDays(days),
      dealerId: parseAdminTestDriveDealerId(dealerId),
      conversionWindowDays: parseAdminTestDriveConversionWindowDays(conversionWindowDays),
    });
    return `${UTF8_BOM}${buildTestDrivePerformanceCsv(report)}`;
  }
}
