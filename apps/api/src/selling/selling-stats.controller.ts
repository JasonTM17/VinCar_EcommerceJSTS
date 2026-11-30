import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SellingStatsService } from './selling-stats.service';
import type { AuthUser } from './selling.service';

export class SellingStatsQueryDto {
  /** ADMIN/DEALER_MANAGER must name the dealer they are inspecting; ignored for SELLER. */
  @IsOptional()
  @IsString()
  dealerId?: string;

  /** Rolling window length in months; the service defaults to 6 when omitted. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24)
  months?: number;
}

@Controller('selling')
@UseGuards(AuthGuard)
export class SellingStatsController {
  constructor(private readonly sellingStats: SellingStatsService) {}

  @Get('stats')
  stats(@CurrentUser() user: AuthUser, @Query() query: SellingStatsQueryDto) {
    return this.sellingStats.stats(user, query.dealerId, query.months);
  }
}
