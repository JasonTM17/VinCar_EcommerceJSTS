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
  async ordersSummary(@CurrentUser() user: any) {
    this.requireAdmin(user);
    const scope = await this.dealerScope(user);
    const total = await this.prisma.order.count({
      where: scope.scoped ? { dealerId: scope.dealerId } : {},
    });
    return { total, scoped: scope.scoped };
  }

  @Get('orders')
  async orders(@CurrentUser() user: any, @Query('skip') skip?: string, @Query('take') take?: string) {
    this.requireAdmin(user);
    // Bounded pagination keeps the legacy 100-row default for the admin hub
    // while letting operators walk the whole order book beyond 20k in stable
    // pages. Skip is a bounded offset (not a silent cap): malformed or
    // out-of-range values are rejected with 400 instead of being rewritten.
    const safeSkip = parseBoundedInt(skip, 'skip', 0, 0, 1_000_000);
    const safeTake = parseBoundedInt(take, 'take', 100, 1, 200);
    const scope = await this.dealerScope(user);
    return this.prisma.order.findMany({
      where: scope.scoped ? { dealerId: scope.dealerId } : {},
      // Never include the full user relation here: it carries passwordHash.
      include: { user: { select: { id: true, email: true, name: true, role: true } }, dealer: true, payments: true, refunds: true, quote: true, reservation: { include: { vehicleUnit: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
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
