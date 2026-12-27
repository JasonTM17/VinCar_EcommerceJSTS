import { Body, Controller, ForbiddenException, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UpdateFlagDto } from './rag.dto';
import { FeatureFlagService } from './feature-flag.service';

@Controller('admin/feature-flags')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminFeatureFlagsController {
  constructor(private readonly flags: FeatureFlagService) {}

  private requireAdmin(user: { role?: string }) {
    if (user?.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get()
  list(@CurrentUser() user: { role?: string }) {
    this.requireAdmin(user);
    return this.flags.list();
  }

  @Patch(':key')
  setEnabled(@CurrentUser() user: { sub: string; role: string }, @Param('key') key: string, @Body() dto: UpdateFlagDto) {
    this.requireAdmin(user);
    return this.flags.setEnabled(key, dto.enabled, user.sub);
  }
}
