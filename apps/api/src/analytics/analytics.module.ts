import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { PromotionAnalyticsController } from './promotion-analytics.controller';
import { PromotionAnalyticsService } from './promotion-analytics.service';

@Module({
  imports: [AuthModule],
  controllers: [AnalyticsController, PromotionAnalyticsController],
  providers: [AnalyticsService, PromotionAnalyticsService, PrismaService],
})
export class AnalyticsModule {}
