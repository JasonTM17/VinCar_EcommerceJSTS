import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminController } from './admin.controller';
@Module({
  imports: [AuthModule, AuditModule, NotificationsModule],
  controllers: [AdminController],
  providers: [],
})
export class AdminModule {}
