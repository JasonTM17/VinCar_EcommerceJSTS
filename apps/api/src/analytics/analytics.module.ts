import { GrowthController } from './growth-events';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RedisModule } from '../common/redis.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { PromotionAnalyticsController } from './promotion-analytics.controller';
import { PromotionAnalyticsService } from './promotion-analytics.service';

@Module({
  imports: [AuthModule, RedisModule],
  controllers: [GrowthController, AnalyticsController, PromotionAnalyticsController],
  providers: [AnalyticsService, PromotionAnalyticsService],
})
export class AnalyticsModule {}
