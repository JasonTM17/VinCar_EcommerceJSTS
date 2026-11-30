import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';

@Module({
  imports: [AuthModule],
  controllers: [SettlementController],
  providers: [SettlementService, PrismaService],
  // PaymentsService/OrdersService import this module to accrue/reverse
  // commissions inside their own transactions.
  exports: [SettlementService],
})
export class SettlementModule {}
