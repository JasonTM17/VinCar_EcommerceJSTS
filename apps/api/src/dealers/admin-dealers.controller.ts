import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * vrUrl may be a same-app path (/vr/<id>) or an absolute https URL. Anything
 * else (javascript:, data:, protocol-relative //host) is rejected so the value
 * can never become a stored XSS vector in the storefront iframe/anchor.
 */
const VR_URL_PATTERN = /^(\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/;
/** Update additionally accepts '' — the explicit clear-to-null signal. */
const VR_URL_UPDATE_PATTERN = /^(|\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/;
const VR_URL_MESSAGE = 'vrUrl phải là đường dẫn nội bộ (/vr/...) hoặc URL https:// hợp lệ.';

export class CreateDealerDto {
  // Plain @IsString() already rejects both null and undefined with a 400 —
  // do NOT add a ValidateIf here: a false condition skips ALL validators on
  // the property, so a missing field would reach Prisma and surface as a 500.
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  province!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  city!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(300)
  address!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  phone!: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(500)
  @Matches(VR_URL_PATTERN, { message: VR_URL_MESSAGE })
  vrUrl?: string;
}

class UpdateDealerDto {
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  province?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  city?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  phone?: string;

  /** Empty string is the explicit "clear" signal (stored as null). */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(500)
  @Matches(VR_URL_UPDATE_PATTERN, { message: VR_URL_MESSAGE })
  vrUrl?: string;
}

class SetDealerStatusDto {
  @IsIn(['ACTIVE', 'INACTIVE'])
  status!: 'ACTIVE' | 'INACTIVE';
}

@Controller('admin/dealers')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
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
      // Every dealer gets the native in-app VR stage by default so the
      // storefront Showroom VR tool works out of the box; an explicit vrUrl
      // overrides it, and PATCH with '' retracts it again.
      if (!dealer.vrUrl) {
        await tx.dealer.update({ where: { id: dealer.id }, data: { vrUrl: `/vr/${dealer.id}` } });
        dealer.vrUrl = `/vr/${dealer.id}`;
      }
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'DEALER_CREATED',
        resource: 'dealer',
        resourceId: dealer.id,
        meta: { name: dealer.name, province: dealer.province, city: dealer.city, vrUrl: dealer.vrUrl },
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
        const value = body[key];
        // Direct (non-HTTP) callers bypass the DTO pipe; guard here too so a
        // null can never reach a non-nullable column and surface as a 500.
        if (value === null || value === undefined) {
          if (value === null) throw new BadRequestException(`${key} must not be null`);
          continue;
        }
        if (value.trim() === '') throw new BadRequestException(`${key} must not be empty`);
        data[key] = value;
      }
      if (body.vrUrl !== undefined) {
        if (body.vrUrl === null) throw new BadRequestException('vrUrl must not be null; send an empty string to clear it');
        if (body.vrUrl !== '' && !VR_URL_PATTERN.test(body.vrUrl)) throw new BadRequestException(VR_URL_MESSAGE);
        data.vrUrl = body.vrUrl === '' ? null : body.vrUrl;
      }
      if (Object.keys(data).length === 0) throw new BadRequestException('No fields to update');
      const updated = await tx.dealer.update({ where: { id }, data });
      // Audit the actual before/after so a vrUrl change stays traceable.
      const changes: Record<string, { from: string | null; to: string | null }> = {};
      for (const key of Object.keys(data) as Array<'name' | 'province' | 'city' | 'address' | 'phone' | 'vrUrl'>) {
        changes[key] = { from: dealer[key], to: data[key] };
      }
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'DEALER_UPDATED',
        resource: 'dealer',
        resourceId: id,
        meta: { name: updated.name, fields: Object.keys(data), changes },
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
