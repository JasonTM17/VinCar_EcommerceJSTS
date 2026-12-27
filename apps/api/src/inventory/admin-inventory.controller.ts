import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from './inventory.service';

export class AllocateOrderDto {
  @IsString()
  vehicleUnitId!: string;
}

export class InventoryHealthQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  dealerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  staleDays?: string;
}

class CreateVehicleUnitDto {
  @IsString()
  dealerId!: string;

  @IsString()
  modelId!: string;

  @IsOptional()
  @IsString()
  trimId?: string;

  @IsOptional()
  @IsString()
  vin?: string;

  @IsOptional()
  @IsIn(['IN_STOCK', 'IN_TRANSIT', 'PREORDER'])
  status?: string;
}

@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminInventoryController {
  constructor(
    private readonly inventory: InventoryService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('inventory')
  units(@CurrentUser() user: { role: string }, @Query('dealerId') dealerId?: string) {
    this.requireAdmin(user);
    return this.inventory.listUnits(dealerId);
  }

  @Get('inventory/reservations')
  reservations(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.inventory.listReservations();
  }

  @Get('inventory/health')
  health(@CurrentUser() user: { role: string }, @Query() query: InventoryHealthQueryDto) {
    this.requireAdmin(user);
    return this.inventory.inventoryHealth(query);
  }

  @Post('inventory/release-expired')
  releaseExpired(@CurrentUser() user: { sub: string; role: string }) {
    this.requireAdmin(user);
    return this.inventory.releaseExpired(user.sub);
  }

  @Post('inventory/vehicle-units')
  createUnit(@CurrentUser() user: { sub: string; role: string }, @Body() dto: CreateVehicleUnitDto) {
    this.requireAdmin(user);
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // A unit's trim must belong to the unit's model: the PKs are independent,
      // so an unchecked pair would value stock from a different car's price.
      if (dto.trimId) {
        const trim = await tx.vehicleTrim.findUnique({ where: { id: dto.trimId }, select: { modelId: true } });
        if (!trim) throw new BadRequestException('TRIM_NOT_FOUND: Phiên bản không tồn tại.');
        if (trim.modelId !== dto.modelId) {
          throw new BadRequestException('TRIM_MODEL_MISMATCH: Phiên bản không thuộc mẫu xe đã chọn.');
        }
      }
      const unit = await tx.vehicleUnit.create({ data: dto });
      await this.audit.record(tx, {
        actorId: user.sub,
        action: 'UNIT_CREATED',
        resource: 'VehicleUnit',
        resourceId: unit.id,
        meta: {
          dealerId: dto.dealerId,
          modelId: dto.modelId,
          trimId: dto.trimId ?? null,
          vin: dto.vin ?? null,
          status: dto.status ?? 'IN_STOCK',
        },
      });
      return unit;
    });
  }

  @Post('orders/:id/allocate')
  allocate(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() body: AllocateOrderDto) {
    this.requireAdmin(user);
    // The actor flows into the service so the audit row is written inside the
    // allocation transaction itself — not in a separate, non-atomic write.
    return this.inventory.allocate(id, body.vehicleUnitId, user.sub);
  }
}
