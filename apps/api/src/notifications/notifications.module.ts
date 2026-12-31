import { Logger, Module } from '@nestjs/common';
import { createEmailSenderFromEnv } from '@autonova/outbox';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminEmailController } from './admin-email.controller';
import { AdminEmailService } from './admin-email.service';
import { AdminOutboxController } from './admin-outbox.controller';
import { EmailTrackingController } from './email-tracking.controller';
import { EMAIL_SENDER } from './notifications.constants';
import { NotificationPreferencesController } from './notification-preferences.controller';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { ProfileController } from './profile.controller';

const emailLogger = new Logger('TransactionalEmail');

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [
    NotificationsController,
    NotificationPreferencesController,
    AdminOutboxController,
    AdminEmailController,
    EmailTrackingController,
    ProfileController,
  ],
  providers: [
    NotificationsService,
    AdminEmailService,
    {
      provide: EMAIL_SENDER,
      useFactory: () => createEmailSenderFromEnv(process.env, { log: (message) => emailLogger.log(message) }),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
