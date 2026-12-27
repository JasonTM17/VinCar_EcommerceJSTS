import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Matches, Min } from 'class-validator';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { AdminCatalogService } from './admin-catalog.service';
import { serializeVehicle } from './serialize-vehicle';
import {
  TRIM_OPTION_CATEGORIES,
  TRIM_OPTION_CATEGORY_ACCESSORY,
  TRIM_OPTION_CATEGORY_INVALID_VI,
  type TrimOptionCategory,
} from './trim-option-categories';

/** Money always travels as a decimal string; the controller parses it with BigInt, so anything else must be a 400, never a 500. */
const MONEY_PATTERN = /^\d{1,15}$/;
const TRIM_OPTION_PRICE_INVALID_VI = 'TRIM_OPTION_PRICE_INVALID: priceVnd phải là một chuỗi số nguyên VND không âm.';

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
  @Min(1)
  rangeKm!: number;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,8}(\.\d{1,2})?$/, { message: 'batteryKwh must be a valid decimal string' })
  batteryKwh?: string;
}

export class CreateColorDto {
  @IsString()
  name!: string;

  @IsString()
  @Matches(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, { message: 'hex must be a #RGB or #RRGGBB color code' })
  hex!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: 'surchargeVnd must be a non-negative integer string' })
  surchargeVnd!: string;
}

export class CreateOptionDto {
  @IsString()
  name!: string;

  @IsString()
  @Matches(MONEY_PATTERN, { message: TRIM_OPTION_PRICE_INVALID_VI })
  priceVnd!: string;

  @IsOptional()
  @IsIn(TRIM_OPTION_CATEGORIES, { message: TRIM_OPTION_CATEGORY_INVALID_VI })
  category?: TrimOptionCategory;
}

export class UpdateTrimDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'basePriceVnd must be a non-negative integer string' })
  basePriceVnd?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  rangeKm?: number;
}

export class UpdateColorDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, { message: 'hex must be a #RGB or #RRGGBB color code' })
  hex?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: 'surchargeVnd must be a non-negative integer string' })
  surchargeVnd?: string;
}

export class UpdateOptionDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  @Matches(MONEY_PATTERN, { message: TRIM_OPTION_PRICE_INVALID_VI })
  priceVnd?: string;

  @IsOptional()
  @IsIn(TRIM_OPTION_CATEGORIES, { message: TRIM_OPTION_CATEGORY_INVALID_VI })
  category?: TrimOptionCategory;
}

@Controller('admin/catalog')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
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
        data: {
          trimId: id,
          name: dto.name,
          priceVnd: BigInt(dto.priceVnd),
          category: dto.category ?? TRIM_OPTION_CATEGORY_ACCESSORY,
        },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_OPTION_CREATED',
        resource: 'TrimOption',
        resourceId: option.id,
        meta: { trimId: id, name: option.name, priceVnd: option.priceVnd.toString(), category: option.category },
      });
      return option;
    });
  }

  /**
   * Price editing for an existing trim: without it a mistyped base price is
   * permanent (the name unique key blocks re-creating the row).
   */
  @Patch('trims/:id')
  updateTrim(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateTrimDto) {
    this.requireAdmin(user);
    if (dto.name === undefined && dto.basePriceVnd === undefined && dto.rangeKm === undefined) {
      throw new BadRequestException('CATALOG_TRIM_NOTHING_TO_UPDATE: Không có trường nào để cập nhật.');
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.vehicleTrim.findUnique({ where: { id }, select: { id: true, name: true, basePriceVnd: true, rangeKm: true } });
      if (!existing) throw new NotFoundException('TRIM_NOT_FOUND: Phiên bản không tồn tại.');
      const trim = await tx.vehicleTrim.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.basePriceVnd !== undefined ? { basePriceVnd: BigInt(dto.basePriceVnd) } : {}),
          ...(dto.rangeKm !== undefined ? { rangeKm: dto.rangeKm } : {}),
        },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_TRIM_UPDATED',
        resource: 'VehicleTrim',
        resourceId: trim.id,
        meta: {
          modelId: trim.modelId,
          changes: {
            name: { from: existing.name, to: trim.name },
            basePriceVnd: { from: existing.basePriceVnd.toString(), to: trim.basePriceVnd.toString() },
            rangeKm: { from: existing.rangeKm, to: trim.rangeKm },
          },
        },
      });
      return trim;
    });
  }

  /** Surcharge/hex editing for an existing exterior colour. */
  @Patch('colors/:id')
  updateColor(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateColorDto) {
    this.requireAdmin(user);
    if (dto.name === undefined && dto.hex === undefined && dto.surchargeVnd === undefined) {
      throw new BadRequestException('CATALOG_COLOR_NOTHING_TO_UPDATE: Không có trường nào để cập nhật.');
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.exteriorColor.findUnique({ where: { id }, select: { id: true, name: true, hex: true, surchargeVnd: true } });
      if (!existing) throw new NotFoundException('COLOR_NOT_FOUND: Màu xe không tồn tại.');
      const color = await tx.exteriorColor.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.hex !== undefined ? { hex: dto.hex } : {}),
          ...(dto.surchargeVnd !== undefined ? { surchargeVnd: BigInt(dto.surchargeVnd) } : {}),
        },
      });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_COLOR_UPDATED',
        resource: 'ExteriorColor',
        resourceId: color.id,
        meta: {
          trimId: color.trimId,
          changes: {
            name: { from: existing.name, to: color.name },
            hex: { from: existing.hex, to: color.hex },
            surchargeVnd: { from: existing.surchargeVnd.toString(), to: color.surchargeVnd.toString() },
          },
        },
      });
      return color;
    });
  }

  @Patch('options/:id')
  updateOption(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: UpdateOptionDto) {
    this.requireAdmin(user);
    const data: Prisma.TrimOptionUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.priceVnd !== undefined) data.priceVnd = BigInt(dto.priceVnd);
    if (dto.category !== undefined) data.category = dto.category;

    return this.prisma.$transaction(async (tx) => {
      const option = await tx.trimOption.update({ where: { id }, data });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_OPTION_UPDATED',
        resource: 'TrimOption',
        resourceId: option.id,
        meta: { trimId: option.trimId, name: option.name, priceVnd: option.priceVnd.toString(), category: option.category },
      });
      return option;
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('TRIM_OPTION_NOT_FOUND: Tùy chọn không tồn tại.');
      }
      throw error;
    });
  }

  @Delete('options/:id')
  deleteOption(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx) => {
      const option = await tx.trimOption.delete({ where: { id } });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'CATALOG_OPTION_DELETED',
        resource: 'TrimOption',
        resourceId: option.id,
        meta: { trimId: option.trimId, name: option.name, priceVnd: option.priceVnd.toString(), category: option.category },
      });
      // The detailed priced snapshot already lives on every quote that selected
      // this option, so deletion only removes it from future configurations.
      return { deleted: true, id: option.id };
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('TRIM_OPTION_NOT_FOUND: Tùy chọn không tồn tại.');
      }
      throw error;
    });
  }
}
