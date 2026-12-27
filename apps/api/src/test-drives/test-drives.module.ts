import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { TestDriveController } from './test-drive.controller';
import { TestDriveService } from './test-drive.service';
import { AdminTestDriveController } from './admin-test-drive.controller';
import { AdminTestDriveService } from './admin-test-drive.service';

@Module({
  imports: [AuthModule, NotificationsModule, AuditModule],
  controllers: [TestDriveController, AdminTestDriveController],
  providers: [TestDriveService, AdminTestDriveService],
})
export class TestDrivesModule {}
