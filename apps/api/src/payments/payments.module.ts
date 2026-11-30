import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsController } from './payments.controller';
import { PaymentsCheckoutController } from './payments-checkout.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [AuthModule, NotificationsModule, AuditModule],
  controllers: [PaymentsController, PaymentsCheckoutController],
  providers: [PaymentsService, PrismaService],
})
export class PaymentsModule {}
