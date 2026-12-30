import { Logger, Module } from '@nestjs/common';
import { createEmailSenderFromEnv } from '@autonova/outbox';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AdminOutboxController } from './admin-outbox.controller';
import { EMAIL_SENDER } from './notifications.constants';
import { NotificationPreferencesController } from './notification-preferences.controller';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

const emailLogger = new Logger('TransactionalEmail');

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [NotificationsController, NotificationPreferencesController, AdminOutboxController],
  providers: [
    NotificationsService,
    {
      provide: EMAIL_SENDER,
      useFactory: () => createEmailSenderFromEnv(process.env, { log: (message) => emailLogger.log(message) }),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
