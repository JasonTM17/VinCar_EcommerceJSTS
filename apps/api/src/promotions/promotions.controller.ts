import { Body, Controller, ForbiddenException, Get, Header, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { assertRole, RolesGuard } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';
import { CreatePromotionDto, UpdatePromotionDto } from './dto';
import { PromotionsService } from './promotions.service';

@Controller()
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService, private readonly prisma: PrismaService) {}

  private requireAdmin(user: { role?: string } | null | undefined) {
    assertRole(user, 'ADMIN');
  }

  @Get('promotions')
  @Header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60')
  listActive(@Query('modelId') modelId?: string) {
    const now = new Date();
    return this.prisma.promotion.findMany({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: now },
        endsAt: { gte: now },
        // A promotion attached to an archived model must not surface on the
        // storefront, even when ?modelId= names it explicitly. Global promotions
        // (no attached models) remain eligible for every published model.
        ...(modelId
          ? {
              OR: [
                { models: { some: { modelId, model: { status: 'PUBLISHED' } } } },
                { models: { none: {} } },
              ],
            }
          : {}),
      },
      // Public read: only the storefront-facing fields, never the raw
      // models/excludedTrims join rows.
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        discountType: true,
        discountValue: true,
        maxDiscountVnd: true,
        minVehiclePriceVnd: true,
        endsAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  @Get('admin/promotions')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  listAll(@CurrentUser() user: { role: string }) {
    this.requireAdmin(user);
    return this.prisma.promotion.findMany({ include: { models: true, excludedTrims: true }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Post('admin/promotions')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  create(@CurrentUser() user: { sub: string; role: string }, @Body() dto: CreatePromotionDto) {
    this.requireAdmin(user);
    return this.promotions.create(dto, user.sub);
  }

  @Patch('admin/promotions/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('ADMIN')
  update(@CurrentUser() user: { sub: string; role: string }, @Param('id') id: string, @Body() body: UpdatePromotionDto) {
    this.requireAdmin(user);
    return this.promotions.update(id, body, user.sub);
  }
}
