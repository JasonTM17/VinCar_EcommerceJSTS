import { Body, Controller, ForbiddenException, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { assertRole, RolesGuard } from '../auth/roles.guard';
import { SendOfferDto } from './crm.dto';
import { CrmService, parseOpportunityQuery } from './crm.service';

interface SignedInUser {
  sub?: string;
  role?: string;
}

@Controller('admin/crm')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  private requireAdmin(user: SignedInUser | null | undefined): string {
    assertRole(user, 'ADMIN');
    if (!user?.sub) throw new ForbiddenException('Admin only');
    return user.sub;
  }

  /** Bounded admin conversion opportunities across expiring quotes, test drives and win-back. */
  @Get('opportunities')
  opportunities(
    @CurrentUser() user: SignedInUser,
    @Query('type') type?: string,
    @Query('limit') limit?: string,
    @Query('days') days?: string,
  ) {
    this.requireAdmin(user);
    const query = parseOpportunityQuery({ type, limit, days });
    return this.crm.opportunities(query);
  }

  /** Active, currently valid coupons allowlisted for the offer composer. */
  @Get('coupons')
  coupons(@CurrentUser() user: SignedInUser) {
    this.requireAdmin(user);
    return this.crm.activeCoupons();
  }

  /** Sends one honest inbox offer to a customer and records the audit row atomically. */
  @Post('opportunities/:userId/offer')
  sendOffer(@CurrentUser() user: SignedInUser, @Param('userId') userId: string, @Body() dto: SendOfferDto) {
    const actorId = this.requireAdmin(user);
    return this.crm.sendOffer({
      actorId,
      userId,
      couponCode: dto.couponCode,
      message: dto.message,
    });
  }
}
