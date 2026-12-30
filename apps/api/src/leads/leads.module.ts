import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { AdminLeadsController } from './admin-leads.controller';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [LeadsController, AdminLeadsController],
  providers: [LeadsService, OptionalAuthGuard],
})
export class LeadsModule {}
