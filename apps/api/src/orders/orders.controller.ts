import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { OrdersService } from './orders.service';
class OrderDto {
  @IsString() quoteId!: string;
  @IsString() dealerId!: string;
  @IsString() idempotencyKey!: string;
  /** Optional coupon code; the discount itself is always computed server-side. */
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{3,32}$/) couponCode?: string;
  /** Optional utm_campaign code captured for marketing attribution. */
  @IsOptional() @IsString() @MaxLength(64) campaignCode?: string;
}
@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Post() create(@CurrentUser() user: any, @Body() dto: OrderDto) { return this.orders.create(user.sub, dto); }
  @Get() list(@CurrentUser() user: any) { return this.orders.list(user.sub); }
}
