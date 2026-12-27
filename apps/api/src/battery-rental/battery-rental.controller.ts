import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { assertRole, RolesGuard } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Read-only battery rental plan endpoints. The public list powers the future
 * storefront picker and must only ever expose ACTIVE plans; the admin list is
 * the management-console view and sees every status. Writes are a later wave —
 * when they land they must follow the promotions controller's audit pattern.
 */
@Controller()
export class BatteryRentalController {
  constructor(private readonly prisma: PrismaService) {}

  private requireAdmin(user: { role?: string } | null | undefined) {
    assertRole(user, 'ADMIN');
  }

  @Get('battery-rental/plans')
  listActive() {
    return this.prisma.batteryRentalPlan.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { monthlyFeeVnd: 'asc' },
      take: 100,
    });
  }

  @Get('admin/battery-rental/plans')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  listAll(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.prisma.batteryRentalPlan.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }
}
