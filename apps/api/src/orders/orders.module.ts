import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { MarketingModule } from '../marketing/marketing.module';
import { SettlementModule } from '../settlement/settlement.module';
import { ReferralModule } from '../referral/referral.module';
import { PrismaService } from '../prisma/prisma.service';
import { OrderLifecycleController } from './order-lifecycle.controller';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [AuthModule, NotificationsModule, InventoryModule, AuditModule, MarketingModule, SettlementModule, ReferralModule],
  controllers: [OrdersController, OrderLifecycleController],
  providers: [OrdersService, PrismaService],
})
export class OrdersModule {}
