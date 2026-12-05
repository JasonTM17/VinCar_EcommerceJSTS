import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { SellingServiceBookingController } from './service-booking-selling.controller';
import { ServiceBookingController } from './service-booking.controller';
import { ServiceBookingService } from './service-booking.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [ServiceBookingController, SellingServiceBookingController],
  providers: [ServiceBookingService, PrismaService],
  exports: [ServiceBookingService],
})
export class ServiceBookingModule {}
