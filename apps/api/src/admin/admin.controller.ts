import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

class CreateSlotDto {
  @IsString()
  dealerId!: string;

  @IsDateString()
  date!: string;

  @IsString()
  startTime!: string;

  @IsInt()
  @Min(1)
  capacity!: number;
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
@UseGuards(AuthGuard)
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireAdmin(user: any) {
    if (!['ADMIN', 'DEALER_MANAGER'].includes(user.role)) throw new ForbiddenException('Admin only');
  }

  @Get('orders')
  orders(@CurrentUser() user: any) {
    this.requireAdmin(user);
    return this.prisma.order.findMany({
      // Never include the full user relation here: it carries passwordHash.
      include: { user: { select: { id: true, email: true, name: true, role: true } }, dealer: true, payments: true, refunds: true, quote: true, reservation: { include: { vehicleUnit: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Get('audit-logs')
  audit(@CurrentUser() user: any) {
    this.requireAdmin(user);
    return this.prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Post('test-drive-slots')
  createSlot(@CurrentUser() user: any, @Body() dto: CreateSlotDto) {
    this.requireAdmin(user);
    return this.prisma.testDriveSlot.create({
      data: { dealerId: dto.dealerId, date: new Date(dto.date), startTime: dto.startTime, capacity: dto.capacity },
    });
  }

  @Get('sellers')
  async listSellers(@CurrentUser() user: any, @Query('dealerId') dealerId?: string) {
    this.requireAdmin(user);
    return this.prisma.user.findMany({
      where: { role: 'SELLER', ...(dealerId ? { dealerId } : {}) },
      select: { id: true, email: true, name: true, role: true, dealerId: true, dealer: { select: { id: true, name: true } }, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  @Post('sellers')
  async createSeller(@CurrentUser() user: any, @Body() dto: CreateSellerDto) {
    this.requireAdmin(user);
    const dealer = await this.prisma.dealer.findUnique({ where: { id: dto.dealerId } });
    if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException('Dealer unavailable');
    const email = dto.email.trim().toLowerCase();
    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException('Email already registered');
    return this.prisma.user.create({
      data: {
        email,
        passwordHash: await bcrypt.hash(dto.password, 12),
        name: dto.name,
        role: 'SELLER',
        dealerId: dto.dealerId,
      },
      select: { id: true, email: true, name: true, role: true, dealerId: true, dealer: { select: { id: true, name: true } }, createdAt: true },
    });
  }

  /** Refund queue: cancellations and late captures produce REQUESTED rows for staff review. */
  @Get('refunds')
  listRefunds(@CurrentUser() user: any, @Query('status') status?: string) {
    this.requireAdmin(user);
    return this.prisma.refund.findMany({
      where: status ? { status } : {},
      include: { order: { select: { id: true, status: true, userId: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  /**
   * REQUESTED -> PROCESSED: the held deposit physically leaves the platform,
   * so the order's REFUND_PENDING payment flips to REFUNDED in the same
   * transaction, with an audit row and a buyer notification.
   */
  @Post('refunds/:id/approve')
  async approveRefund(@CurrentUser() user: any, @Param('id') id: string, @Body() dto: RefundReviewDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const refund = await tx.refund.findUnique({ where: { id } });
      if (!refund) throw new NotFoundException('Refund not found');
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
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const refund = await tx.refund.findUnique({ where: { id } });
      if (!refund) throw new NotFoundException('Refund not found');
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
