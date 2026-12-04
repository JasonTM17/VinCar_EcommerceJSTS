import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';
import { SettlementStatsController } from './stats.controller';
import { SettlementStatsService } from './stats.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [SettlementController, SettlementStatsController],
  providers: [SettlementService, SettlementStatsService, PrismaService],
  // PaymentsService/OrdersService import this module to accrue/reverse
  // commissions inside their own transactions.
  exports: [SettlementService],
})
export class SettlementModule {}
