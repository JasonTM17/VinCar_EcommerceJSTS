import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { OrdersService } from './orders.service';

class CancelOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class DeliverOrderDto {
  /** Optional staff handover note; persisted only in the audit metadata. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

class DeliverOrderScopeQueryDto {
  /** Required for ADMIN, pinned server-side for SELLER/DEALER_MANAGER. */
  @IsOptional()
  @IsString()
  dealerId?: string;
}

@Controller()
export class OrderLifecycleController {
  constructor(private readonly orders: OrdersService) {}

  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() user: { sub: string }) {
    return this.orders.profile(user.sub);
  }

  @Post('orders/:id/cancel')
  @UseGuards(AuthGuard)
  cancel(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() dto: CancelOrderDto) {
    return this.orders.cancel(user.sub, user.role, id, dto.reason);
  }

  /**
   * Dealer-scoped staff handover action used by both the seller portal and the
   * admin order table. Keeping it under `/selling` avoids a second admin-only
   * implementation of the same lifecycle edge; ADMIN passes `dealerId` exactly
   * as on every other scoped selling endpoint.
   */
  @Post('selling/orders/:id/deliver')
  @UseGuards(AuthGuard)
  deliver(
    @CurrentUser() user: { sub: string; role: string },
    @Param('id') id: string,
    @Body() dto: DeliverOrderDto,
    @Query() query: DeliverOrderScopeQueryDto,
  ) {
    return this.orders.deliver(user, id, query.dealerId, dto?.note);
  }
}
