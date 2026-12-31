import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { HealthController } from './health/health.controller';
import { AuthModule } from './auth/auth.module';
import { CatalogModule } from './catalog/catalog.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { QuotesModule } from './quotes/quotes.module';
import { OrdersModule } from './orders/orders.module';
import { PaymentsModule } from './payments/payments.module';
import { DealersModule } from './dealers/dealers.module';
import { AdminModule } from './admin/admin.module';
import { FinanceModule } from './finance/finance.module';
import { PricingModule } from './pricing/pricing.module';
import { PromotionsModule } from './promotions/promotions.module';
import { CartModule } from './cart/cart.module';
import { BatteryRentalModule } from './battery-rental/battery-rental.module';
import { NotificationsModule } from './notifications/notifications.module';
import { InventoryModule } from './inventory/inventory.module';
import { AuditModule } from './audit/audit.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { TestDrivesModule } from './test-drives/test-drives.module';
import { ChatModule } from './chat/chat.module';
import { CmsModule } from './cms/cms.module';
import { RagModule } from './rag/rag.module';
import { MarketingModule } from './marketing/marketing.module';
import { SettlementModule } from './settlement/settlement.module';
import { SellingModule } from './selling/selling.module';
import { ServiceBookingModule } from './service-booking/service-booking.module';
import { TradeInModule } from './trade-in/trade-in.module';
import { MyFinanceModule } from './my-finance/my-finance.module';
import { ReferralModule } from './referral/referral.module';
import { CustomerInsightsModule } from './customer-insights/customer-insights.module';
import { CrmModule } from './crm/crm.module';
import { EngagementModule } from './engagement/engagement.module';
import { LeadsModule } from './leads/leads.module';
import { ReviewsModule } from './reviews/reviews.module';
import { SalesStrategyModule } from './sales-strategy/sales-strategy.module';
import { SeoModule } from './seo/seo.module';
import { MaintenanceService } from './maintenance.service';
import { GrowthMaintenanceService } from './analytics/growth-maintenance.service';
import { RedisModule } from './common/redis.module';
import { RedisService } from './common/redis.service';
import { RedisThrottlerStorage } from './common/redis-throttler.storage';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env.smtp', '.env.local', '.env'] }),
    PrismaModule,
    RedisModule,
    // Generous global ceiling; credential endpoints carry a much tighter limit.
    // Redis storage shares the counters across replicas and falls back to the
    // framework's in-process storage when Redis is unset or unavailable.
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [{ ttl: 60_000, limit: 600 }],
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
    AuthModule,
    CatalogModule,
    CartModule,
    RecommendationsModule,
    PricingModule,
    PromotionsModule,
    BatteryRentalModule,
    NotificationsModule,
    InventoryModule,
    AuditModule,
    AnalyticsModule,
    FinanceModule,
    QuotesModule,
    OrdersModule,
    PaymentsModule,
    DealersModule,
    TestDrivesModule,
    ChatModule,
    CmsModule,
    RagModule,
    MarketingModule,
    SettlementModule,
    SellingModule,
    ServiceBookingModule,
    TradeInModule,
    MyFinanceModule,
    ReferralModule,
    CustomerInsightsModule,
    CrmModule,
    EngagementModule,
    LeadsModule,
    ReviewsModule,
    SalesStrategyModule,
    SeoModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [GrowthMaintenanceService, MaintenanceService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
