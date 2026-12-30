import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { assertRole, RolesGuard } from '../auth/roles.guard';
import { UpdateLeadDto } from './leads.dto';
import { LeadsService, type LeadAuthUser } from './leads.service';

@Controller('admin/chat-leads')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminLeadsController {
  constructor(private readonly leads: LeadsService) {}

  private requireAdmin(user: LeadAuthUser | null | undefined) {
    assertRole(user, 'ADMIN');
  }

  @Get()
  list(
    @CurrentUser() user: LeadAuthUser,
    @Query('status') status?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.leads.list({ status, q, page, limit });
  }

  @Patch(':id')
  update(@CurrentUser() user: LeadAuthUser, @Param('id') id: string, @Body() dto: UpdateLeadDto) {
    this.requireAdmin(user);
    return this.leads.update(user.sub, id, dto);
  }
}
