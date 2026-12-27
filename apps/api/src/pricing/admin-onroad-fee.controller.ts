import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { CreateOnRoadFeeRuleDto, UpdateOnRoadFeeRuleDto } from './admin-onroad-fee.dto';
import { AdminOnRoadFeeService } from './admin-onroad-fee.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller('admin/on-road-fee-rules')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminOnRoadFeeController {
  constructor(private readonly feeRules: AdminOnRoadFeeService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get()
  list(@CurrentUser() user: AdminUser) {
    this.requireAdmin(user);
    return this.feeRules.list();
  }

  @Post()
  create(@CurrentUser() user: AdminUser, @Body() dto: CreateOnRoadFeeRuleDto) {
    this.requireAdmin(user);
    return this.feeRules.create(dto, user.sub);
  }

  @Patch(':id')
  update(@CurrentUser() user: AdminUser, @Param('id') id: string, @Body() dto: UpdateOnRoadFeeRuleDto) {
    this.requireAdmin(user);
    return this.feeRules.update(id, dto, user.sub);
  }
}
