import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from './prisma/prisma.service';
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
import { ReviewsModule } from './reviews/reviews.module';
import { MaintenanceService } from './maintenance.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Generous global ceiling; credential endpoints carry a much tighter limit.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 600 }]),
    AuthModule,
    CatalogModule,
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
    ReviewsModule,
    AdminModule,
  ],
  controllers: [HealthController],
  providers: [PrismaService, MaintenanceService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
