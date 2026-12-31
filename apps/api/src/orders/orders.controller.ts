import { Body, Headers, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { REFERRAL_CODE_INPUT_PATTERN, REFERRAL_ERRORS } from '../referral/referral.constants';
import { OrdersService } from './orders.service';
export class OrderDto {
  @IsString() @MaxLength(64) quoteId!: string;
  @IsString() @MaxLength(64) dealerId!: string;
  /** Client-generated retry key; the pattern matches UUIDs and slug-style keys. */
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,80}$/, { message: 'idempotencyKey must be 8-80 chars of letters, digits, "_" or "-"' })
  idempotencyKey!: string;
  /** Optional coupon code; the discount itself is always computed server-side. */
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{3,32}$/) couponCode?: string;
  /** Optional utm_campaign code captured for marketing attribution. */
  @IsOptional() @IsString() @MaxLength(64) campaignCode?: string;
  /** Optional friend-referral code; lowercase input is accepted and canonicalized server-side. */
  @IsOptional() @IsString() @Matches(REFERRAL_CODE_INPUT_PATTERN, { message: REFERRAL_ERRORS.invalidFormat }) referralCode?: string;
  /** Optional customer-owned accepted trade-in request; the amount is never client input. */
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MaxLength(64)
  tradeInRequestId?: string;
}
@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Post() create(@CurrentUser() user: any, @Body() dto: OrderDto, @Headers('x-growth-session') session?: string) { return this.orders.create(user.sub, dto, session); }
  @Get() list(@CurrentUser() user: any) { return this.orders.list(user.sub); }
  @Get(':id') detail(@CurrentUser() user: any, @Param('id') id: string) { return this.orders.detail(user.sub, id); }
}
