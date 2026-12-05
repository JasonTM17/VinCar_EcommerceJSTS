import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AdminCatalogService } from './admin-catalog.service';
import { serializeVehicle } from './serialize-vehicle';

/** Money always travels as a decimal string; the controller parses it with BigInt, so anything else must be a 400, never a 500. */
const MONEY_PATTERN = /^\d{1,15}$/;

class CreateModelDto {
  @IsString()
  brandId!: string;

  @IsString()
  name!: string;

  @IsString()
  slug!: string;

  @IsString()
  category!: string;

  @IsInt()
  @Min(1)
  seats!: number;

  @IsString()
  powertrain!: string;
}

export class UpdateModelDto {
  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISHED', 'ARCHIVED'])
  status?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  category?: string;
}

export class CreateTrimDto {
  @IsString()
  name!: string;

  /** VND as a decimal string so no precision is lost. */
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'basePriceVnd must be a non-negative integer string' })
  basePriceVnd!: string;

  @IsInt()
  rangeKm!: number;

  @IsOptional()
  @IsString()
  batteryKwh?: string;
}

export class CreateColorDto {
  @IsString()
  name!: string;

  @IsString()
  hex!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: 'surchargeVnd must be a non-negative integer string' })
  surchargeVnd!: string;
}

export class CreateOptionDto {
  @IsString()
  name!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: 'priceVnd must be a non-negative integer string' })
  priceVnd!: string;
}

@Controller('admin/catalog')
@UseGuards(AuthGuard)
export class AdminCatalogController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly adminCatalog: AdminCatalogService,
  ) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('brands')
  async listBrands(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.adminCatalog.listBrands();
  }

  @Get('vehicles')
  async listVehicles(
    @CurrentUser() user: { role: string },
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '50',
  ) {
    this.requireAdmin(user);
    const requestedPage = Number(page);
    const requestedSize = Number(pageSize);
    const p = Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
    const size = Number.isSafeInteger(requestedSize) ? Math.min(100, Math.max(1, requestedSize || 50)) : 50;
    const skip = (p - 1) * size;
    const where: Record<string, unknown> = {};
    if (status && ['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) where['status'] = status;
    if (q) where['name'] = { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
    const [items, total] = await Promise.all([
      this.prisma.vehicleModel.findMany({
        where,
        include: { brand: true, trims: { include: { colors: true, options: true }, orderBy: { basePriceVnd: 'asc' } } },
        skip,
        take: size,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.vehicleModel.count({ where }),
    ]);
    return { data: items.map(serializeVehicle), meta: { page: p, pageSize: size, total, pages: Math.ceil(total / size) } };
  }

  @Post('vehicle-models')
  createModel(@CurrentUser() user: { sub: string; role: string }, @Body() dto: CreateModelDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const model = await tx.vehicleModel.create({
        data: {
          brandId: dto.brandId,
          name: dto.name,
          slug: dto.slug,
          category: dto.category,
          seats: dto.seats,
          powertrain: dto.powertrain,
        },
        include: { brand: true },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_MODEL_CREATED',
        resource: 'VehicleModel',
        resourceId: model.id,
        meta: { name: model.name, slug: model.slug, category: model.category },
      });
      return model;
    });
  }

  @Patch('vehicle-models/:id')
  updateModel(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateModelDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const model = await tx.vehicleModel.update({ where: { id }, data: dto });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_MODEL_UPDATED',
        resource: 'VehicleModel',
        resourceId: model.id,
        meta: { status: model.status, name: model.name, category: model.category },
      });
      return model;
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Vehicle not found');
      }
      throw error;
    });
  }

  @Post('vehicle-models/:id/trims')
  createTrim(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: CreateTrimDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const trim = await tx.vehicleTrim.create({
        data: {
          modelId: id,
          name: dto.name,
          basePriceVnd: BigInt(dto.basePriceVnd),
          rangeKm: dto.rangeKm,
          batteryKwh: dto.batteryKwh ?? null,
        },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_TRIM_CREATED',
        resource: 'VehicleTrim',
        resourceId: trim.id,
        meta: { modelId: id, name: trim.name, basePriceVnd: trim.basePriceVnd.toString() },
      });
      return trim;
    });
  }

  @Post('trims/:id/colors')
  createColor(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: CreateColorDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const color = await tx.exteriorColor.create({
        data: { trimId: id, name: dto.name, hex: dto.hex, surchargeVnd: BigInt(dto.surchargeVnd) },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_COLOR_CREATED',
        resource: 'ExteriorColor',
        resourceId: color.id,
        meta: { trimId: id, name: color.name, surchargeVnd: color.surchargeVnd.toString() },
      });
      return color;
    });
  }

  @Post('trims/:id/options')
  createOption(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: CreateOptionDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const option = await tx.trimOption.create({
        data: { trimId: id, name: dto.name, priceVnd: BigInt(dto.priceVnd) },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_OPTION_CREATED',
        resource: 'TrimOption',
        resourceId: option.id,
        meta: { trimId: id, name: option.name, priceVnd: option.priceVnd.toString() },
      });
      return option;
    });
  }
}
