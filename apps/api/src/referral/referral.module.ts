import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminReferralController } from './admin-referral.controller';
import { ReferralController } from './referral.controller';
import { ReferralService } from './referral.service';

@Module({
  imports: [AuthModule, AuditModule, NotificationsModule],
  controllers: [ReferralController, AdminReferralController],
  providers: [ReferralService, PrismaService],
  // Orders creates the PENDING row; payments qualifies it at the deposit-paid
  // realization point. Both operations stay inside the caller's transaction.
  exports: [ReferralService],
})
export class ReferralModule {}
