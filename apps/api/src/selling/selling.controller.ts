import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SellingService } from './selling.service';
import type { AuthUser } from './selling.service';

/** ADMIN/DEALER_MANAGER must name the dealer they are inspecting; ignored for SELLER. */
export class DealerScopeQueryDto {
  @IsOptional()
  @IsString()
  dealerId?: string;
}

export class ListOrdersQueryDto extends DealerScopeQueryDto {
  /** Uppercase enum values only, e.g. PENDING_DEPOSIT — mirrors the analytics filter. */
  @IsOptional()
  @Matches(/^[A-Z_]{3,40}$/, { message: 'Invalid status filter' })
  status?: string;
}

export class RevenueQueryDto extends DealerScopeQueryDto {
  /** Rolling window length in months; the service defaults to 12 when omitted. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  months?: number;
}

@Controller('selling')
@UseGuards(AuthGuard)
export class SellingController {
  constructor(private readonly selling: SellingService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthUser, @Query() query: DealerScopeQueryDto) {
    return this.selling.overview(user, query.dealerId);
  }

  @Get('orders')
  orders(@CurrentUser() user: AuthUser, @Query() query: ListOrdersQueryDto) {
    return this.selling.listOrders(user, query.dealerId, query.status);
  }

  @Get('orders/:id')
  orderDetail(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: DealerScopeQueryDto) {
    return this.selling.orderDetail(user, id, query.dealerId);
  }

  @Get('revenue')
  revenue(@CurrentUser() user: AuthUser, @Query() query: RevenueQueryDto) {
    return this.selling.revenue(user, query.dealerId, query.months);
  }

  @Get('payouts')
  payouts(@CurrentUser() user: AuthUser, @Query() query: DealerScopeQueryDto) {
    return this.selling.listPayouts(user, query.dealerId);
  }

  @Get('inventory')
  inventory(@CurrentUser() user: AuthUser, @Query() query: DealerScopeQueryDto) {
    return this.selling.inventory(user, query.dealerId);
  }

  @Get('test-drives')
  testDrives(@CurrentUser() user: AuthUser, @Query() query: DealerScopeQueryDto) {
    return this.selling.listTestDrives(user, query.dealerId);
  }
}
