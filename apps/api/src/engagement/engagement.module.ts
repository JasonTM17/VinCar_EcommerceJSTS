import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { OptionalAuthGuard } from '../auth/optional-auth.guard';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminLoyaltyController } from './admin-loyalty.controller';
import { AdminWaitlistController } from './admin-waitlist.controller';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyService } from './loyalty.service';
import { WaitlistController } from './waitlist.controller';
import { WaitlistService } from './waitlist.service';

@Module({
  imports: [AuthModule, NotificationsModule, AuditModule],
  controllers: [WaitlistController, AdminWaitlistController, LoyaltyController, AdminLoyaltyController],
  providers: [WaitlistService, LoyaltyService, OptionalAuthGuard],
})
export class EngagementModule {}
