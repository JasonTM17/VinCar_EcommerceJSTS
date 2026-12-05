import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminTradeInController } from './trade-in-admin.controller';
import { SellingTradeInController } from './trade-in-selling.controller';
import { TradeInController } from './trade-in.controller';
import { TradeInService } from './trade-in.service';

@Module({
  imports: [AuthModule, AuditModule, NotificationsModule],
  controllers: [TradeInController, AdminTradeInController, SellingTradeInController],
  providers: [TradeInService, PrismaService],
  exports: [TradeInService],
})
export class TradeInModule {}
