import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SeoService } from './seo.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class SeoController {
  constructor(private readonly seo: SeoService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  /** Content & catalog SEO audit for the admin SEO workspace. */
  @Get('admin/seo/audit')
  audit(@CurrentUser() user: AdminUser) {
    this.requireAdmin(user);
    return this.seo.audit();
  }
}
