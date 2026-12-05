import { Logger, Module } from '@nestjs/common';
import { createEmailSenderFromEnv } from '@autonova/outbox';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../prisma/prisma.service';
import { AdminOutboxController } from './admin-outbox.controller';
import { EMAIL_SENDER } from './notifications.constants';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

const emailLogger = new Logger('TransactionalEmail');

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController, AdminOutboxController],
  providers: [
    NotificationsService,
    PrismaService,
    {
      provide: EMAIL_SENDER,
      useFactory: () => createEmailSenderFromEnv(process.env, { log: (message) => emailLogger.log(message) }),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
