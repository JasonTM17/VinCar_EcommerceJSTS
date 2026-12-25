import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminOnRoadFeeController } from './admin-onroad-fee.controller';
import { AdminOnRoadFeeService } from './admin-onroad-fee.service';
import { PricingController } from './pricing.controller';
import { PricingService } from './pricing.service';

@Module({
  imports: [PromotionsModule, AuthModule, AuditModule],
  controllers: [PricingController, AdminOnRoadFeeController],
  providers: [PricingService, AdminOnRoadFeeService, PrismaService],
  exports: [PricingService],
})
export class PricingModule {}
