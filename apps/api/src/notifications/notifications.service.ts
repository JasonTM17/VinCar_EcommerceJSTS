import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { dispatchOutbox, emailTrackingConfigFromEnv, type EmailSendResult, type EmailSender } from '@autonova/outbox';
import { PrismaService } from '../prisma/prisma.service';
import {
  EMAIL_SENDER,
  NOTIFICATION_DEFAULT_PAGE_SIZE,
  NOTIFICATION_ERRORS,
  NOTIFICATION_MAX_PAGE_SIZE,
} from './notifications.constants';

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  body: true,
  href: true,
  readAt: true,
  // Internal legacy mirror only; serializeNotification never exposes it.
  read: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

type NotificationRecord = Prisma.NotificationGetPayload<{ select: typeof NOTIFICATION_SELECT }>;

function serializeNotification(notification: NotificationRecord) {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
    href: notification.href,
    // Rows migrated from the boolean-only inbox may not have a real read instant.
    // Fall back to creation time for those already-read rows so they never look
    // unread to a readAt-only client; unread rows still expose null.
    readAt: notification.readAt ?? (notification.read ? notification.createdAt : null),
    createdAt: notification.createdAt,
  };
}

function normalizePagination(pageInput?: number, limitInput?: number) {
  const page = pageInput ?? 1;
  const limit = limitInput ?? NOTIFICATION_DEFAULT_PAGE_SIZE;
  const valid =
    Number.isSafeInteger(page) &&
    page >= 1 &&
    Number.isSafeInteger(limit) &&
    limit >= 1 &&
    limit <= NOTIFICATION_MAX_PAGE_SIZE;
  if (!valid) throw new BadRequestException(NOTIFICATION_ERRORS.paginationInvalid);
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip)) throw new BadRequestException(NOTIFICATION_ERRORS.paginationInvalid);
  return { page, limit, skip };
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService, @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender) {}

  /** Writes an outbox event inside the caller's transaction. */
  async publish(tx: Prisma.TransactionClient, type: string, payload: Prisma.InputJsonValue) {
    await tx.outboxEvent.create({ data: { type, payload } });
  }

  /**
   * Writes an email-only lifecycle event inside the caller's transaction. Use
   * this when the same transaction already creates the immediate inbox row via
   * notify(): the asynchronous outbox processor then sends email without
   * creating a duplicate inbox notification.
   */
  async publishEmail(tx: Prisma.TransactionClient, type: string, payload: Prisma.InputJsonObject) {
    await this.publish(tx, type, { ...payload, channels: ['email'] });
  }

  /**
   * Writes a customer inbox row. Callers that are mutating domain state pass
   * their transaction client as the final argument, so the notification either
   * commits with that state transition or rolls back with it — the same
   * consistency rule as AuditService.record. Hooks are idempotent because they
   * run only after the transition's atomic conditional claim succeeds; replayed
   * requests exit before a second claim and therefore never write a duplicate.
   */
  async notify(userId: string, type: string, title: string, body: string, href?: string, tx?: Prisma.TransactionClient) {
    const data = { userId, type, title, body, href: href ?? null };
    if (tx) return tx.notification.create({ data });
    return this.prisma.notification.create({ data });
  }

  /** Shared with the background worker so both paths apply identical rules. */
  dispatch() {
    return dispatchOutbox(this.prisma, 100, undefined, {
      emailSender: this.emailSender,
      tracking: emailTrackingConfigFromEnv(process.env) ?? undefined,
      onError: (eventId, error) => {
        this.logger.warn(`Outbox event ${eventId} failed transiently: ${error instanceof Error ? error.message : String(error)}`);
      },
    });
  }

  /** Admin email-center test send through the configured provider without queueing outbox/inbox rows. */
  sendTestEmail(
    to: string,
    message: { subject: string; html: string; text: string; idempotencyKey: string; listUnsubscribeUrl?: string },
  ): Promise<EmailSendResult> {
    return this.emailSender.send({ to, ...message });
  }

  /** Owner-scoped inbox page with exact total and cross-page unread count. */
  async listForUser(userId: string, pageInput?: number, limitInput?: number) {
    const { page, limit, skip } = normalizePagination(pageInput, limitInput);
    const where = { userId } satisfies Prisma.NotificationWhereInput;
    const [notifications, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        select: NOTIFICATION_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null, read: false } }),
    ]);

    return {
      data: notifications.map(serializeNotification),
      unreadCount,
      meta: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }

  /**
   * Idempotent owner-scoped read edge. The conditional update carries both the
   * owner and the unread state; a replay or foreign id falls through to an
   * owner-scoped read, which either returns the already-read row or the same
   * machine-prefixed 404 used for a missing row (never an ownership oracle).
   */
  async markRead(userId: string, id: string) {
    const claimed = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null, read: false },
      // `read` is the legacy boolean mirror. It is part of the unread predicate
      // so rows written before this feature cannot reappear as unread when a
      // fresh database applies migrations in timestamp order; writes still use
      // readAt as the canonical API state and mirror the boolean for old reads.
      data: { readAt: new Date(), read: true },
    });
    if (claimed.count > 0) {
      const updated = await this.prisma.notification.findUniqueOrThrow({ where: { id }, select: NOTIFICATION_SELECT });
      return serializeNotification(updated);
    }

    const existing = await this.prisma.notification.findFirst({ where: { id, userId }, select: NOTIFICATION_SELECT });
    if (!existing) throw new NotFoundException(NOTIFICATION_ERRORS.notFound);
    return serializeNotification(existing);
  }

  /** Marks every currently unread row for exactly one owner; safe to replay. */
  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null, read: false },
      data: { readAt: new Date(), read: true },
    });
    return { updatedCount: result.count, unreadCount: 0 };
  }
}
