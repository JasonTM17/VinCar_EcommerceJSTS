import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { IsDateString, IsEmail, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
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

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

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
}
