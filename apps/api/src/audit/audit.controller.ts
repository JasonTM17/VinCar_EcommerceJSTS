import { Controller, ForbiddenException, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UTF8_BOM } from '../common/csv';
import { AuditLogQueryDto } from './audit.dto';
import { AuditService } from './audit.service';

interface AdminUser {
  sub: string;
  email: string;
  role: string;
}

@Controller('admin/audit-logs')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  private requireAdmin(user: { role: string }) {
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin only');
  }

  @Get()
  list(@CurrentUser() user: AdminUser, @Query() query: AuditLogQueryDto) {
    this.requireAdmin(user);
    return this.audit.search(query);
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="audit-logs.csv"')
  exportCsv(@CurrentUser() user: AdminUser, @Query() query: AuditLogQueryDto) {
    this.requireAdmin(user);
    return this.audit.exportCsv(query, user.sub).then((csv) => `${UTF8_BOM}${csv}`);
  }
}
