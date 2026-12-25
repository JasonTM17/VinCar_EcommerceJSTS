import { Controller, ForbiddenException, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { SeoService } from './seo.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller()
@UseGuards(AuthGuard)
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
