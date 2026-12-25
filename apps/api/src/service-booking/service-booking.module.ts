import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminServiceOpsController } from './admin-service-ops.controller';
import { AdminServiceOpsService } from './admin-service-ops.service';
import { SellingServiceBookingController } from './service-booking-selling.controller';
import { ServiceBookingController } from './service-booking.controller';
import { ServiceBookingService } from './service-booking.service';

@Module({
  imports: [AuthModule, AuditModule, NotificationsModule],
  controllers: [ServiceBookingController, SellingServiceBookingController, AdminServiceOpsController],
  providers: [ServiceBookingService, AdminServiceOpsService, PrismaService],
  exports: [ServiceBookingService],
})
export class ServiceBookingModule {}
