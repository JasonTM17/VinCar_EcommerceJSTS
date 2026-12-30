import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UpdateWaitlistStatusDto } from './engagement.dto';
import type { AuthUser } from './engagement.types';
import { WaitlistService } from './waitlist.service';

@Controller('admin/waitlist')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminWaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  private requireAdmin(user: AuthUser | null | undefined) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('status') status?: string,
    @Query('modelId') modelId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    this.requireAdmin(user);
    return this.waitlist.adminList({ status, modelId, page, limit });
  }

  @Post(':id/notify')
  notify(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.requireAdmin(user);
    return this.waitlist.notify(user.sub, id);
  }

  @Patch(':id')
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateWaitlistStatusDto) {
    this.requireAdmin(user);
    return this.waitlist.updateStatus(user.sub, id, dto.status);
  }
}
