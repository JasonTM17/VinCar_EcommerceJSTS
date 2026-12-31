import { Body, Controller, Get, Header, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard, assertRole } from '../auth/roles.guard';
import { AI_BRIEF_RATE_LIMIT } from './sales-strategy.constants';
import { parseAiBriefBody, parseStrategyQuery } from './sales-strategy.dto';
import { SalesStrategyService } from './sales-strategy.service';

/**
 * ADMIN-only sales-strategy analytics: review psychology, sales metrics,
 * inventory and deterministic recommendations for the admin statistics table.
 */
@Controller('admin/sales-strategy')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class SalesStrategyController {
  constructor(private readonly service: SalesStrategyService) {}

  private requireAdmin(user: { role?: string } | null | undefined) {
    assertRole(user, 'ADMIN');
  }

  @Get()
  @Header('Cache-Control', 'private, no-cache')
  getStrategy(@CurrentUser() user: { role?: string }, @Query() query: Record<string, unknown>) {
    this.requireAdmin(user);
    const days = parseStrategyQuery(query);
    return this.service.getStrategy(days);
  }

  @Post('ai-brief')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: AI_BRIEF_RATE_LIMIT, ttl: 60_000 } })
  generateAiBrief(@CurrentUser() user: { role?: string }, @Body() body: unknown) {
    this.requireAdmin(user);
    const days = parseAiBriefBody(body);
    return this.service.generateAiBrief(days);
  }
}
