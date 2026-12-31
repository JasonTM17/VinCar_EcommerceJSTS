import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  TRACKED_EMAIL_TYPES,
  listTransactionalEmailTypes,
  renderTransactionalEmail,
} from '@autonova/outbox';
import { AuditService } from '../audit/audit.service';
import { buildPageMeta, parsePositiveInt } from '../common/query';
import { PrismaService } from '../prisma/prisma.service';
import { buildEmailSamplePayload } from './email-samples';
import { NotificationsService } from './notifications.service';

export const EMAIL_CENTER_ERRORS = {
  templateUnknown: 'EMAIL_TEMPLATE_UNKNOWN: Mẫu email không tồn tại.',
  recipientInvalid: 'EMAIL_TEST_RECIPIENT_INVALID: Địa chỉ email nhận thử không hợp lệ.',
  outboxNotFound: 'EMAIL_OUTBOX_NOT_FOUND: Không tìm thấy sự kiện email.',
  outboxNotEmail: 'EMAIL_OUTBOX_NOT_EMAIL: Sự kiện này không phải email có thể gửi lại.',
  outboxNotFailed: 'EMAIL_OUTBOX_NOT_FAILED: Chỉ có thể gửi lại sự kiện đang ở trạng thái FAILED.',
  outboxRetryConflict: 'EMAIL_OUTBOX_RETRY_CONFLICT: Sự kiện vừa được xử lý bởi tiến trình khác.',
  statusInvalid: 'EMAIL_OUTBOX_STATUS_INVALID: Trạng thái lọc không hợp lệ.',
  typeInvalid: 'EMAIL_OUTBOX_TYPE_INVALID: Loại sự kiện email không hợp lệ.',
  daysInvalid: 'EMAIL_ANALYTICS_DAYS_INVALID: Số ngày phân tích phải trong khoảng 1..180.',
} as const;

const OUTBOX_STATUSES = ['PENDING', 'PROCESSING', 'PROCESSED', 'FAILED'] as const;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OUTBOX_PAGE_SIZE = 25;
const OUTBOX_MAX_PAGE_SIZE = 100;
const ANALYTICS_DAYS_DEFAULT = 30;
const ANALYTICS_DAYS_MAX = 180;
const ANALYTICS_EVENT_LIMIT = 50_000;
const BULK_RETRY_LIMIT = 100;
const OUTBOX_SELECT = {
  id: true,
  type: true,
  status: true,
  attempts: true,
  createdAt: true,
  processedAt: true,
} as const;

function rateBps(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.floor((numerator * 10_000) / denominator);
}

@Injectable()
export class AdminEmailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private emailTypes(): string[] {
    return listTransactionalEmailTypes();
  }

  /** Password-reset links are single-use and short-lived; never requeue them. */
  private retryableEmailTypes(): string[] {
    return this.emailTypes().filter((type) => type !== 'PASSWORD_RESET');
  }

  private assertTemplate(type: string | undefined): string {
    const trimmed = typeof type === 'string' ? type.trim() : '';
    if (!trimmed || !this.emailTypes().includes(trimmed)) {
      throw new BadRequestException(EMAIL_CENTER_ERRORS.templateUnknown);
    }
    return trimmed;
  }

  private renderSample(type: string) {
    const rendered = renderTransactionalEmail(type, buildEmailSamplePayload(type));
    if (!rendered) throw new BadRequestException(EMAIL_CENTER_ERRORS.templateUnknown);
    return rendered;
  }

  listTemplates() {
    return {
      types: this.emailTypes(),
      trackedTypes: [...TRACKED_EMAIL_TYPES].filter((type) => this.emailTypes().includes(type)),
    };
  }

  preview(typeInput: string | undefined) {
    const type = this.assertTemplate(typeInput);
    return { type, ...this.renderSample(type) };
  }

  async testSend(actorId: string, typeInput: string | undefined, toInput: string | undefined) {
    const type = this.assertTemplate(typeInput);
    const to = typeof toInput === 'string' ? toInput.trim() : '';
    if (!to || to.length > 320 || !EMAIL_PATTERN.test(to)) {
      throw new BadRequestException(EMAIL_CENTER_ERRORS.recipientInvalid);
    }
    const rendered = this.renderSample(type);
    const result = await this.notifications.sendTestEmail(to, {
      ...rendered,
      idempotencyKey: `email-test/${randomUUID()}`,
    });
    await this.prisma.$transaction(async (tx) =>
      this.audit.record(tx, {
        actorId,
        action: 'EMAIL_TEMPLATE_TEST_SENT',
        resource: 'EmailTemplate',
        resourceId: type,
        meta: { templateType: type, provider: result.provider, skipped: result.skipped === true },
      }),
    );
    return {
      ok: true as const,
      type,
      provider: result.provider,
      skipped: result.skipped === true,
    };
  }

  async listOutbox(input: { status?: string; type?: string; page?: string; limit?: string }) {
    const emailTypes = this.emailTypes();
    const rawStatus = typeof input.status === 'string' ? input.status.trim() : '';
    if (rawStatus && !(OUTBOX_STATUSES as readonly string[]).includes(rawStatus)) {
      throw new BadRequestException(EMAIL_CENTER_ERRORS.statusInvalid);
    }
    const rawType = typeof input.type === 'string' ? input.type.trim() : '';
    if (rawType && !emailTypes.includes(rawType)) {
      throw new BadRequestException(EMAIL_CENTER_ERRORS.typeInvalid);
    }
    const page = parsePositiveInt(input.page, 'page', 1, 1_000_000);
    const limit = parsePositiveInt(input.limit, 'limit', OUTBOX_PAGE_SIZE, OUTBOX_MAX_PAGE_SIZE);
    const typeFilter = rawType ? rawType : { in: emailTypes };
    const where = {
      type: typeFilter,
      ...(rawStatus ? { status: rawStatus } : {}),
    };
    const [rows, total, grouped] = await Promise.all([
      this.prisma.outboxEvent.findMany({
        where,
        select: OUTBOX_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.outboxEvent.count({ where }),
      this.prisma.outboxEvent.groupBy({
        by: ['status'],
        where: { type: typeFilter },
        _count: { _all: true },
      }),
    ]);
    const summary: Record<string, number> = { PENDING: 0, PROCESSING: 0, PROCESSED: 0, FAILED: 0 };
    for (const row of grouped) {
      summary[row.status] = row._count._all;
    }
    return {
      data: rows,
      meta: buildPageMeta(page, limit, total),
      summary,
    };
  }

  async retryOutbox(actorId: string, idInput: string) {
    const id = typeof idInput === 'string' ? idInput.trim() : '';
    const row = id
      ? await this.prisma.outboxEvent.findUnique({ where: { id }, select: OUTBOX_SELECT })
      : null;
    if (!row) throw new NotFoundException(EMAIL_CENTER_ERRORS.outboxNotFound);
    if (!this.retryableEmailTypes().includes(row.type)) {
      throw new BadRequestException(EMAIL_CENTER_ERRORS.outboxNotEmail);
    }
    if (row.status !== 'FAILED') {
      throw new ConflictException(EMAIL_CENTER_ERRORS.outboxNotFailed);
    }
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.outboxEvent.updateMany({
        where: { id, status: 'FAILED' },
        data: { status: 'PENDING', attempts: 0, processedAt: null },
      });
      if (claimed.count === 0) throw new ConflictException(EMAIL_CENTER_ERRORS.outboxRetryConflict);
      await this.audit.record(tx, {
        actorId,
        action: 'EMAIL_OUTBOX_RETRIED',
        resource: 'OutboxEvent',
        resourceId: id,
        meta: { type: row.type },
      });
      return { ...row, status: 'PENDING', attempts: 0, processedAt: null };
    });
  }

  async retryAllFailed(actorId: string) {
    const emailTypes = this.retryableEmailTypes();
    return this.prisma.$transaction(async (tx) => {
      const failed = await tx.outboxEvent.findMany({
        where: { status: 'FAILED', type: { in: emailTypes } },
        select: { id: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: BULK_RETRY_LIMIT,
      });
      if (failed.length === 0) return { retried: 0 };
      const ids = failed.map((row) => row.id);
      const updated = await tx.outboxEvent.updateMany({
        where: { id: { in: ids }, status: 'FAILED' },
        data: { status: 'PENDING', attempts: 0, processedAt: null },
      });
      if (updated.count > 0) {
        await this.audit.record(tx, {
          actorId,
          action: 'EMAIL_OUTBOX_RETRY_BULK',
          resource: 'OutboxEvent',
          meta: { count: updated.count },
        });
      }
      return { retried: updated.count };
    });
  }

  async analytics(daysInput?: string) {
    let days = ANALYTICS_DAYS_DEFAULT;
    if (daysInput !== undefined && daysInput.trim() !== '') {
      if (!/^\d+$/.test(daysInput.trim())) throw new BadRequestException(EMAIL_CENTER_ERRORS.daysInvalid);
      days = Number(daysInput.trim());
      if (!Number.isSafeInteger(days) || days < 1 || days > ANALYTICS_DAYS_MAX) {
        throw new BadRequestException(EMAIL_CENTER_ERRORS.daysInvalid);
      }
    }
    const now = new Date();
    const from = new Date(now.getTime() - days * 86400000);
    const tracked = TRACKED_EMAIL_TYPES.filter((type) => this.emailTypes().includes(type));
    const [sentRows, engagement] = await Promise.all([
      this.prisma.outboxEvent.groupBy({
        by: ['type', 'status'],
        where: { type: { in: tracked }, status: 'PROCESSED', createdAt: { gte: from } },
        _count: { _all: true },
      }),
      this.prisma.emailEngagementEvent.findMany({
        where: { createdAt: { gte: from } },
        select: { eventType: true, eventId: true, kind: true, targetUrl: true },
        orderBy: { createdAt: 'desc' },
        take: ANALYTICS_EVENT_LIMIT,
      }),
    ]);

    const sentByType = new Map<string, number>();
    for (const row of sentRows) {
      if (row.status === 'PROCESSED') sentByType.set(row.type, row._count._all);
    }
    const stats = new Map<
      string,
      { openedUnique: Set<string>; clickedUnique: Set<string>; openedTotal: number; clickedTotal: number }
    >();
    for (const type of tracked) {
      stats.set(type, { openedUnique: new Set(), clickedUnique: new Set(), openedTotal: 0, clickedTotal: 0 });
    }
    const linkCounts = new Map<string, number>();
    for (const row of engagement) {
      const current = stats.get(row.eventType);
      if (!current) continue;
      if (row.kind === 'OPEN') {
        current.openedTotal += 1;
        current.openedUnique.add(row.eventId);
      } else if (row.kind === 'CLICK') {
        current.clickedTotal += 1;
        current.clickedUnique.add(row.eventId);
        if (row.targetUrl) linkCounts.set(row.targetUrl, (linkCounts.get(row.targetUrl) ?? 0) + 1);
      }
    }

    const byType = tracked.map((type) => {
      const current = stats.get(type)!;
      const sent = sentByType.get(type) ?? 0;
      return {
        type,
        sent,
        openedUnique: current.openedUnique.size,
        openedTotal: current.openedTotal,
        clickedUnique: current.clickedUnique.size,
        clickedTotal: current.clickedTotal,
        openRateBps: rateBps(current.openedUnique.size, sent),
        clickRateBps: rateBps(current.clickedUnique.size, sent),
      };
    });
    const uniqueOpened = new Set<string>();
    const uniqueClicked = new Set<string>();
    for (const current of stats.values()) {
      for (const id of current.openedUnique) uniqueOpened.add(id);
      for (const id of current.clickedUnique) uniqueClicked.add(id);
    }
    const sent = tracked.reduce((sum, type) => sum + (sentByType.get(type) ?? 0), 0);
    const topLinks = [...linkCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([url, clicks]) => ({ url, clicks }));

    return {
      windowDays: days,
      from: from.toISOString(),
      to: now.toISOString(),
      sent,
      openedUnique: uniqueOpened.size,
      clickedUnique: uniqueClicked.size,
      openRateBps: rateBps(uniqueOpened.size, sent),
      clickRateBps: rateBps(uniqueClicked.size, sent),
      byType,
      topLinks,
      truncated: engagement.length >= ANALYTICS_EVENT_LIMIT,
    };
  }
}
