import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminController } from './admin.controller';
@Module({
  imports: [AuthModule, AuditModule, NotificationsModule],
  controllers: [AdminController],
  providers: [PrismaService],
})
export class AdminModule {}
