import { Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from './engagement.types';
import { LoyaltyService } from './loyalty.service';

@Controller('admin/loyalty')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  private requireAdmin(user: AuthUser | null | undefined) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('tier') tier?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.loyalty.adminList({ tier, q, page, limit });
  }
}
