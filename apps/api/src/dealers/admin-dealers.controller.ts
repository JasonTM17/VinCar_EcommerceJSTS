import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

class CreateDealerDto {
  @IsString()
  @MaxLength(200)
  name!: string;

  @IsString()
  @MaxLength(120)
  province!: string;

  @IsString()
  @MaxLength(120)
  city!: string;

  @IsString()
  @MaxLength(300)
  address!: string;

  @IsString()
  @MaxLength(40)
  phone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  vrUrl?: string;
}

class UpdateDealerDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  province?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  vrUrl?: string;
}

class SetDealerStatusDto {
  @IsIn(['ACTIVE', 'INACTIVE'])
  status!: 'ACTIVE' | 'INACTIVE';
}

@Controller('admin/dealers')
@UseGuards(AuthGuard)
export class AdminDealersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private requireAdmin(user: { role?: string }) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get()
  list(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.prisma.dealer.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }], take: 500 });
  }

  @Post()
  async create(@CurrentUser() user: { sub: string; role: string }, @Body() body: CreateDealerDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.create({
        data: {
          name: body.name,
          province: body.province,
          city: body.city,
          address: body.address,
          phone: body.phone,
          ...(body.vrUrl ? { vrUrl: body.vrUrl } : {}),
        },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'DEALER_CREATED',
        resource: 'dealer',
        resourceId: dealer.id,
        meta: { name: dealer.name, province: dealer.province, city: dealer.city },
      });
      return dealer;
    });
  }

  @Patch(':id')
  async update(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() body: UpdateDealerDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.findUnique({ where: { id } });
      if (!dealer) throw new NotFoundException('Dealer not found');
      const data: Record<string, string | null> = {};
      for (const key of ['name', 'province', 'city', 'address', 'phone'] as const) {
        if (body[key] !== undefined) data[key] = body[key] as string;
      }
      if (body.vrUrl !== undefined) data.vrUrl = body.vrUrl === '' ? null : body.vrUrl;
      const updated = await tx.dealer.update({ where: { id }, data });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'DEALER_UPDATED',
        resource: 'dealer',
        resourceId: id,
        meta: { name: updated.name, fields: Object.keys(data) },
      });
      return updated;
    });
  }

  @Patch(':id/status')
  async setStatus(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() body: SetDealerStatusDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const dealer = await tx.dealer.findUnique({ where: { id } });
      if (!dealer) throw new NotFoundException('Dealer not found');
      const updated = await tx.dealer.update({ where: { id }, data: { status: body.status } });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'DEALER_STATUS',
        resource: 'dealer',
        resourceId: id,
        meta: { name: dealer.name, status: body.status },
      });
      return updated;
    });
  }
}
