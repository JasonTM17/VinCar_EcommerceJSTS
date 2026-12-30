import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { parsePositiveInt } from '../common/query';
import { AdjustLedgerDto, CreateCommissionRuleDto, CreatePayoutDto, RejectPayoutDto } from './dto';
import { SettlementService } from './settlement.service';

export class UpdateCommissionRuleStatusDto {
  @IsIn(['ACTIVE', 'DISABLED'])
  status!: string;
}

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class SettlementController {
  constructor(private readonly settlement: SettlementService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get('admin/settlement/revenue')
  revenue(@CurrentUser() user: AdminUser, @Query('from') from?: string, @Query('to') to?: string) {
    this.requireAdmin(user);
    return this.settlement.revenue({ from, to });
  }

  @Get('admin/commission-rules')
  listCommissionRules(@CurrentUser() user: AdminUser) {
    this.requireAdmin(user);
    return this.settlement.listCommissionRules();
  }

  @Post('admin/commission-rules')
  createCommissionRule(@CurrentUser() user: AdminUser, @Body() dto: CreateCommissionRuleDto) {
    this.requireAdmin(user);
    return this.settlement.createCommissionRule(dto, user.sub);
  }

  @Patch('admin/commission-rules/:id/status')
  setCommissionRuleStatus(
    @CurrentUser() user: AdminUser,
    @Param('id') id: string,
    @Body() body: UpdateCommissionRuleStatusDto,
  ) {
    this.requireAdmin(user);
    return this.settlement.setCommissionRuleStatus(id, body.status, user.sub);
  }

  @Get('admin/payouts')
  listPayouts(@CurrentUser() user: AdminUser, @Query('status') status?: string) {
    this.requireAdmin(user);
    return this.settlement.listPayouts(status);
  }

  @Post('admin/payouts')
  createPayout(@CurrentUser() user: AdminUser, @Body() dto: CreatePayoutDto) {
    this.requireAdmin(user);
    return this.settlement.createPayout(dto, user.sub);
  }

  @Post('admin/payouts/:id/approve')
  approvePayout(@CurrentUser() user: AdminUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.settlement.approvePayout(user.sub, id);
  }

  @Post('admin/payouts/:id/pay')
  payPayout(@CurrentUser() user: AdminUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.settlement.payPayout(user.sub, id);
  }

  @Post('admin/payouts/:id/reject')
  rejectPayout(@CurrentUser() user: AdminUser, @Param('id') id: string, @Body() body: RejectPayoutDto) {
    this.requireAdmin(user);
    return this.settlement.rejectPayout(user.sub, id, body.note);
  }

  @Post('admin/ledger/adjust')
  adjustLedger(@CurrentUser() user: AdminUser, @Body() dto: AdjustLedgerDto) {
    this.requireAdmin(user);
    return this.settlement.adjustLedger(dto, user.sub);
  }

  @Get('admin/ledger')
  listLedger(
    @CurrentUser() user: AdminUser,
    @Query('dealerId') dealerId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.settlement.listLedger(
      dealerId?.trim() || undefined,
      parsePositiveInt(page, 'page', 1, 1_000_000),
      parsePositiveInt(limit, 'limit', 50, 200),
    );
  }
}
