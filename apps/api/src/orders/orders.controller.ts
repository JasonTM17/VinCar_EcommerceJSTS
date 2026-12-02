import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { OrdersService } from './orders.service';
class OrderDto {
  @IsString() @MaxLength(64) quoteId!: string;
  @IsString() @MaxLength(64) dealerId!: string;
  /** Client-generated retry key; the pattern matches UUIDs and slug-style keys. */
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,80}$/, { message: 'idempotencyKey must be 8-80 chars of letters, digits, "_" or "-"' })
  idempotencyKey!: string;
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
