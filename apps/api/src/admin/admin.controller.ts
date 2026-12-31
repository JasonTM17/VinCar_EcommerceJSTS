import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { assertRole, RolesGuard } from '../auth/roles.guard';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildPageMeta, parsePositiveInt } from '../common/query';
import {
  ADMIN_ORDER_ID_PATTERN,
  buildAdminOrderDetail,
  ORDER_DETAIL_AUDIT_LIMIT,
  ORDER_DETAIL_AUDIT_SELECT,
  ORDER_DETAIL_INCLUDE,
  ORDER_DETAIL_LEDGER_LIMIT,
  ORDER_DETAIL_LEDGER_SELECT,
} from './admin-order-detail';

class CreateSlotDto {
  @IsString()
  @MaxLength(64)
  dealerId!: string;

  /** Vietnam service day as YYYY-MM-DD. A full timestamp is rejected: slots are
   * keyed by UTC midnight of the service day, so an offset datetime would store
   * an arbitrary instant and the slot would be invisible on the day it opened. */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date phải có dạng YYYY-MM-DD' })
  date!: string;

  /** 24-hour HH:mm; "9:00" would sort after "14:00" and dodge the unique key. */
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'startTime phải có dạng HH:mm' })
  startTime!: string;

  @IsInt()
  @Min(1)
  @Max(200)
  capacity!: number;
}

const SERVICE_DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Refund lifecycle values; a typo or lowercase used to render an empty queue
 * with a 200 instead of rejecting the filter. */
const REFUND_STATUSES = ['REQUESTED', 'PROCESSED', 'REJECTED'];

/** Order lifecycle values; filters are validated before any DB read. */
const ORDER_STATUSES = ['PENDING_DEPOSIT', 'DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED', 'CANCELLED'] as const;
type AdminOrderStatus = (typeof ORDER_STATUSES)[number];

/** Allowed list sorts; every sort ends with a unique tie-breaker so deep
 * pagination is stable when many rows share a created-at millisecond or amount. */
const ORDER_SORTS = ['createdAt_desc', 'createdAt_asc', 'amount_desc', 'amount_asc', 'deposit_desc', 'deposit_asc'] as const;
type AdminOrderSort = (typeof ORDER_SORTS)[number];

const ORDER_SORT_ORDER_BY: Record<AdminOrderSort, Prisma.OrderOrderByWithRelationInput[]> = {
  createdAt_desc: [{ createdAt: 'desc' }, { id: 'desc' }],
  createdAt_asc: [{ createdAt: 'asc' }, { id: 'asc' }],
  amount_desc: [{ amountVnd: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  amount_asc: [{ amountVnd: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
  deposit_desc: [{ depositVnd: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  deposit_asc: [{ depositVnd: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
};

const ORDER_SEARCH_MAX_LENGTH = 120;
const ORDER_QUERY_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ORDER_QUERY_ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

interface ParsedAdminOrderFilters {
  q?: string;
  status?: AdminOrderStatus;
  dealerId?: string;
  from?: Date;
  to?: Date;
  sort: AdminOrderSort;
}

function assertOrderCalendarDate(year: number, month: number, day: number, field: string): void {
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(check.getTime()) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new BadRequestException(`${field} không phải ngày hợp lệ`);
  }
}

/**
 * Date-only bounds cover the whole UTC day (to = 23:59:59.999Z), while an
 * ISO-8601 bound with timezone names an exact instant — matching the admin
 * audit-log explorer. Bounds are inclusive on both ends.
 */
function parseOrderDateBound(raw: string | undefined, field: 'from' | 'to'): Date | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadRequestException(`${field} không hợp lệ`);
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 40) throw new BadRequestException(`${field} không hợp lệ`);
  const dateOnly = ORDER_QUERY_DATE_PATTERN.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    assertOrderCalendarDate(year, month, day, field);
    return field === 'from'
      ? new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
      : new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
  }
  const iso = ORDER_QUERY_ISO_PATTERN.exec(trimmed);
  if (!iso) {
    throw new BadRequestException(`${field} phải là YYYY-MM-DD hoặc ISO-8601 kèm múi giờ`);
  }
  assertOrderCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]), field);
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`${field} không hợp lệ`);
  return parsed;
}

function parseOrderSearchFilter(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new BadRequestException('q không hợp lệ');
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > ORDER_SEARCH_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new BadRequestException(`q tối đa ${ORDER_SEARCH_MAX_LENGTH} ký tự`);
  }
  return trimmed;
}

function parseAdminOrderFilters(input: {
  q?: string;
  status?: string;
  dealerId?: string;
  from?: string;
  to?: string;
  sort?: string;
}): ParsedAdminOrderFilters {
  const q = parseOrderSearchFilter(input.q);
  let status: AdminOrderStatus | undefined;
  if (input.status !== undefined) {
    if (typeof input.status !== 'string' || !ORDER_STATUSES.includes(input.status as AdminOrderStatus)) {
      throw new BadRequestException('status không hợp lệ');
    }
    status = input.status as AdminOrderStatus;
  }
  let dealerId: string | undefined;
  if (input.dealerId !== undefined) {
    if (typeof input.dealerId !== 'string') throw new BadRequestException('dealerId không hợp lệ');
    const trimmed = input.dealerId.trim();
    if (!ADMIN_ORDER_ID_PATTERN.test(trimmed)) throw new BadRequestException('dealerId không hợp lệ');
    dealerId = trimmed;
  }
  const from = parseOrderDateBound(input.from, 'from');
  const to = parseOrderDateBound(input.to, 'to');
  if (from && to && from.getTime() > to.getTime()) {
    throw new BadRequestException('from phải trước hoặc bằng to');
  }
  let sort: AdminOrderSort = 'createdAt_desc';
  if (input.sort !== undefined) {
    if (typeof input.sort !== 'string' || !ORDER_SORTS.includes(input.sort as AdminOrderSort)) {
      throw new BadRequestException('sort không hợp lệ');
    }
    sort = input.sort as AdminOrderSort;
  }
  return {
    ...(q ? { q } : {}),
    ...(status ? { status } : {}),
    ...(dealerId ? { dealerId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    sort,
  };
}

function buildAdminOrderWhere(
  scope: { scoped: boolean; dealerId: string },
  filters: ParsedAdminOrderFilters,
): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = {};
  // A DEALER_MANAGER is pinned to their own dealer: any dealerId query is
  // validated above but never widens or redirects their scope.
  if (scope.scoped) where.dealerId = scope.dealerId;
  else if (filters.dealerId) where.dealerId = filters.dealerId;
  if (filters.status) where.status = filters.status;
  if (filters.from || filters.to) {
    where.createdAt = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }
  if (filters.q) {
    const q = filters.q;
    where.OR = [
      { id: { contains: q, mode: 'insensitive' } },
      {
        user: {
          is: {
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { email: { contains: q, mode: 'insensitive' } },
            ],
          },
        },
      },
      { dealer: { is: { name: { contains: q, mode: 'insensitive' } } } },
      { reservation: { is: { vehicleUnit: { is: { vin: { contains: q, mode: 'insensitive' } } } } } },
    ];
  }
  return where;
}

function decimalString(value: bigint | number | null | undefined): string {
  return value === null || value === undefined ? '0' : value.toString();
}

function normalizeOrderStatusCounts(
  rows: Array<{ status: string; _count: { _all: number } }>,
): Array<{ status: string; count: number }> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.status, (counts.get(row.status) ?? 0) + row._count._all);
  }
  const knownOrder = ORDER_STATUSES as readonly string[];
  const result: Array<{ status: string; count: number }> = [];
  for (const status of knownOrder) {
    if (counts.has(status)) result.push({ status, count: counts.get(status) ?? 0 });
  }
  for (const status of [...counts.keys()].filter((key) => !knownOrder.includes(key)).sort()) {
    result.push({ status, count: counts.get(status) ?? 0 });
  }
  return result;
}

/**
 * Strict integer query param in an inclusive range. A missing param takes the
 * documented default; a present but malformed value (decimals, signs, trailing
 * text, empty string) is rejected instead of being clamped or silently ignored,
 * so an operator paging past 20k rows never receives a different slice than the
 * one they requested.
 */
function parseBoundedInt(raw: string | undefined, name: string, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new BadRequestException(`${name} không hợp lệ`);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException(`${name} phải trong khoảng ${min}..${max}`);
  }
  return parsed;
}

/** Strict YYYY-MM-DD → UTC midnight, rejecting impossible calendar dates. */
function parseServiceDay(value: string): Date {
  const match = SERVICE_DAY_PATTERN.exec(value);
  if (!match) throw new BadRequestException('date phải có dạng YYYY-MM-DD');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException('date không phải ngày hợp lệ');
  }
  return parsed;
}

class CreateSellerDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  name!: string;

  @IsString()
  dealerId!: string;
}

class RefundReviewDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN', 'DEALER_MANAGER')
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireAdmin(user: { role?: string } | null | undefined) {
    assertRole(user, 'ADMIN', 'DEALER_MANAGER');
  }

  /**
   * DEALER_MANAGER runs the admin hub scoped to their own showroom; ADMIN is
   * platform-wide. An unbound manager resolves to a dealer id that cannot
   * exist so every read fails closed instead of leaking another dealer's rows.
   */
  private async dealerScope(user: { sub: string; role: string }): Promise<{ scoped: boolean; dealerId: string }> {
    if (user.role !== 'DEALER_MANAGER') return { scoped: false, dealerId: '' };
    const me = await this.prisma.user.findUnique({ where: { id: user.sub }, select: { dealerId: true } });
    return { scoped: true, dealerId: me?.dealerId ?? '__unbound_dealer__' };
  }

  /**
   * Lightweight count for the same scope as `orders`: the hub needs to show
   * "đang xem 100/N" and offer load-more instead of pretending the newest 100
   * rows are the whole order book.
   */
  @Get('orders/summary')
  async ordersSummary(
    @CurrentUser() user: any,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('dealerId') dealerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('sort') sort?: string,
  ) {
    this.requireAdmin(user);
    // Validate every filter before touching the database (including the
    // manager scope lookup) so malformed requests fail fast with 400.
    const filters = parseAdminOrderFilters({ q, status, dealerId, from, to, sort });
    const scope = await this.dealerScope(user);
    const where = buildAdminOrderWhere(scope, filters);
    // Aggregate/groupBy run in Postgres over the exact filtered set — exact
    // no matter how many rows match, unlike summing the loaded page client-side.
    const [total, sums, statusRows] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.aggregate({
        where,
        _sum: { amountVnd: true, depositVnd: true, discountVnd: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
    ]);
    return {
      total,
      scoped: scope.scoped,
      gmvVnd: decimalString(sums._sum.amountVnd),
      depositVnd: decimalString(sums._sum.depositVnd),
      discountVnd: decimalString(sums._sum.discountVnd),
      byStatus: normalizeOrderStatusCounts(statusRows),
    };
  }

  @Get('orders')
  async orders(
    @CurrentUser() user: any,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('dealerId') dealerId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('sort') sort?: string,
  ) {
    this.requireAdmin(user);
    // Bounded pagination keeps the legacy 100-row default for the admin hub
    // while letting operators walk the whole order book beyond 20k in stable
    // pages. Skip is a bounded offset (not a silent cap): malformed or
    // out-of-range values are rejected with 400 instead of being rewritten.
    const safeSkip = parseBoundedInt(skip, 'skip', 0, 0, 1_000_000);
    const safeTake = parseBoundedInt(take, 'take', 100, 1, 200);
    const filters = parseAdminOrderFilters({ q, status, dealerId, from, to, sort });
    const scope = await this.dealerScope(user);
    return this.prisma.order.findMany({
      where: buildAdminOrderWhere(scope, filters),
      // Never include the full user relation here: it carries passwordHash.
      include: { user: { select: { id: true, email: true, name: true, role: true } }, dealer: true, payments: true, refunds: true, quote: true, reservation: { include: { vehicleUnit: true } } },
      orderBy: ORDER_SORT_ORDER_BY[filters.sort],
      skip: safeSkip,
      take: safeTake,
    });
  }

  /**
   * Admin order drawer detail. Declared after `orders/summary` so the static
   * route wins over the `:id` parameter. DEALER_MANAGER is constrained to their
   * own dealer at the query boundary AND re-checked after the read so a foreign
   * order is indistinguishable from a missing one (404, no data leak).
   */
  @Get('orders/:id')
  async orderDetail(@CurrentUser() user: any, @Param('id') id: string) {
    this.requireAdmin(user);
    if (typeof id !== 'string' || !ADMIN_ORDER_ID_PATTERN.test(id)) {
      throw new BadRequestException('Mã đơn hàng không hợp lệ');
    }
    const scope = await this.dealerScope(user);
    const order = await this.prisma.order.findFirst({
      where: scope.scoped ? { id, dealerId: scope.dealerId } : { id },
      include: ORDER_DETAIL_INCLUDE,
    });
    if (!order || (scope.scoped && order.dealerId !== scope.dealerId)) {
      throw new NotFoundException('Order not found');
    }
    const [ledgerEntries, auditLogs] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where: { orderId: order.id },
        select: ORDER_DETAIL_LEDGER_SELECT,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: ORDER_DETAIL_LEDGER_LIMIT,
      }),
      this.prisma.auditLog.findMany({
        where: {
          OR: [
            { resourceId: order.id },
            { meta: { path: ['orderId'], equals: order.id } },
          ],
        },
        select: ORDER_DETAIL_AUDIT_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: ORDER_DETAIL_AUDIT_LIMIT,
      }),
    ]);
    return buildAdminOrderDetail(order, ledgerEntries, auditLogs);
  }

  @Post('test-drive-slots')
  async createSlot(@CurrentUser() user: any, @Body() dto: CreateSlotDto) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    const dealerId = scope.scoped ? scope.dealerId : dto.dealerId;
    const serviceDay = parseServiceDay(dto.date);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const slot = await tx.testDriveSlot.create({
        data: { dealerId, date: serviceDay, startTime: dto.startTime, capacity: dto.capacity },
      });
      await this.auditService.record(tx, {
        actorId: user.sub,
        action: 'SLOT_CREATED',
        resource: 'TestDriveSlot',
        resourceId: slot.id,
        meta: { dealerId, date: dto.date, startTime: dto.startTime, capacity: dto.capacity },
      });
      return slot;
    });
  }

  @Get('sellers')
  async listSellers(@CurrentUser() user: any, @Query('dealerId') dealerId?: string) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    return this.prisma.user.findMany({
      where: { role: 'SELLER', ...(scope.scoped ? { dealerId: scope.dealerId } : dealerId ? { dealerId } : {}) },
      select: { id: true, email: true, name: true, role: true, dealerId: true, dealer: { select: { id: true, name: true } }, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Post('sellers')
  async createSeller(@CurrentUser() user: any, @Body() dto: CreateSellerDto) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    if (scope.scoped) dto.dealerId = scope.dealerId;
    // Hash before opening the transaction: bcrypt is pure CPU work and must not
    // hold a transaction open. The audit row never carries the password or the hash.
    const passwordHash = await bcrypt.hash(dto.password, 12);
    const email = dto.email.trim().toLowerCase();
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const dealer = await tx.dealer.findUnique({ where: { id: dto.dealerId } });
      if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException('Dealer unavailable');
      const exists = await tx.user.findUnique({ where: { email } });
      if (exists) throw new ConflictException('Email already registered');
      const seller = await tx.user.create({
        data: {
          email,
          passwordHash,
          name: dto.name,
          role: 'SELLER',
          dealerId: dto.dealerId,
        },
        select: { id: true, email: true, name: true, role: true, dealerId: true, dealer: { select: { id: true, name: true } }, createdAt: true },
      });
      await this.auditService.record(tx, {
        actorId: user.sub,
        action: 'SELLER_CREATED',
        resource: 'User',
        resourceId: seller.id,
        meta: { email, role: 'SELLER', dealerId: dto.dealerId },
      });
      return seller;
    });
  }

  /** Refund queue: cancellations and late captures produce REQUESTED rows for staff review. */
  @Get('refunds')
  async listRefunds(
    @CurrentUser() user: any,
    @Query('status') status?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    if (status !== undefined && !REFUND_STATUSES.includes(status)) {
      throw new BadRequestException('status không hợp lệ');
    }
    const where = {
      ...(status ? { status } : {}),
      ...(scope.scoped ? { order: { dealerId: scope.dealerId } } : {}),
    };
    const pageNumber = parsePositiveInt(page, 'page', 1, 1_000_000);
    const pageSize = parsePositiveInt(limit, 'limit', 50, 200);
    // total + paging make the queue complete: without them the newest 200 rows
    // were presented as the whole queue, so the oldest requests (the ones owed
    // longest) were unreachable from any screen.
    const [total, data] = await Promise.all([
      this.prisma.refund.count({ where }),
      this.prisma.refund.findMany({
        where,
        include: { order: { select: { id: true, status: true, userId: true } } },
        // createdAt alone is not a total order: two rows in the same
        // millisecond could swap places between pages.
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (pageNumber - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { data, meta: buildPageMeta(pageNumber, pageSize, total) };
  }

  /**
   * REQUESTED -> PROCESSED: the held deposit physically leaves the platform,
   * so the order's REFUND_PENDING payment flips to REFUNDED in the same
   * transaction, with an audit row and a buyer notification.
   */
  @Post('refunds/:id/approve')
  async approveRefund(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: RefundReviewDto) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const refund = await tx.refund.findUnique({ where: { id } });
      if (!refund) throw new NotFoundException('Refund not found');
      if (scope.scoped) {
        const owner = await tx.order.findUnique({ where: { id: refund.orderId }, select: { dealerId: true } });
        if (owner?.dealerId !== scope.dealerId) throw new ForbiddenException('Refund belongs to another dealer');
      }
      const claimed = await tx.refund.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: 'PROCESSED' } });
      if (claimed.count === 0) throw new BadRequestException('Refund is not REQUESTED');
      await tx.payment.updateMany({ where: { orderId: refund.orderId, status: 'REFUND_PENDING' }, data: { status: 'REFUNDED' } });
      const order = await tx.order.findUnique({ where: { id: refund.orderId }, select: { userId: true } });
      await this.notifications.publish(tx, 'REFUND_PROCESSED', {
        userId: order?.userId,
        orderId: refund.orderId,
        refundId: refund.id,
        amountVnd: refund.amountVnd.toString(),
      });
      await this.auditService.record(tx, {
        actorId: user.sub,
        action: 'REFUND_PROCESSED',
        resource: 'Refund',
        resourceId: refund.id,
        meta: { orderId: refund.orderId, amountVnd: refund.amountVnd.toString(), note: dto?.note ?? null },
      });
      return tx.refund.findUnique({ where: { id }, include: { order: { select: { id: true, status: true } } } });
    });
  }

  /**
   * REQUESTED -> REJECTED: the deposit stays with the platform, so the held
   * payment returns to SUCCEEDED and the buyer is told the refund was denied.
   */
  @Post('refunds/:id/reject')
  async rejectRefund(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: RefundReviewDto) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const refund = await tx.refund.findUnique({ where: { id } });
      if (!refund) throw new NotFoundException('Refund not found');
      if (scope.scoped) {
        const owner = await tx.order.findUnique({ where: { id: refund.orderId }, select: { dealerId: true } });
        if (owner?.dealerId !== scope.dealerId) throw new ForbiddenException('Refund belongs to another dealer');
      }
      const claimed = await tx.refund.updateMany({ where: { id, status: 'REQUESTED' }, data: { status: 'REJECTED' } });
      if (claimed.count === 0) throw new BadRequestException('Refund is not REQUESTED');
      await tx.payment.updateMany({ where: { orderId: refund.orderId, status: 'REFUND_PENDING' }, data: { status: 'SUCCEEDED' } });
      const order = await tx.order.findUnique({ where: { id: refund.orderId }, select: { userId: true } });
      await this.notifications.publish(tx, 'REFUND_REJECTED', {
        userId: order?.userId,
        orderId: refund.orderId,
        refundId: refund.id,
        amountVnd: refund.amountVnd.toString(),
      });
      await this.auditService.record(tx, {
        actorId: user.sub,
        action: 'REFUND_REJECTED',
        resource: 'Refund',
        resourceId: refund.id,
        meta: { orderId: refund.orderId, amountVnd: refund.amountVnd.toString(), note: dto?.note ?? null },
      });
      return tx.refund.findUnique({ where: { id }, include: { order: { select: { id: true, status: true } } } });
    });
  }
}
