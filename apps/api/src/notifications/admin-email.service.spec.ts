import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AdminEmailService, EMAIL_CENTER_ERRORS } from './admin-email.service';
import { NotificationsService } from './notifications.service';

function makeService() {
  const outboxEvent = {
    findMany: jest.fn(),
    count: jest.fn(),
    groupBy: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
  };
  const emailEngagementEvent = { findMany: jest.fn() };
  const tx = { outboxEvent };
  const prisma = {
    outboxEvent,
    emailEngagementEvent,
    $transaction: jest.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  } as unknown as PrismaService;
  const notifications = { sendTestEmail: jest.fn().mockResolvedValue({ provider: 'smtp', providerId: 'id-1' }) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return {
    service: new AdminEmailService(
      prisma,
      notifications as unknown as NotificationsService,
      audit as unknown as AuditService,
    ),
    prisma,
    outboxEvent,
    emailEngagementEvent,
    notifications,
    audit,
    tx,
  };
}

const outboxRow = {
  id: 'evt-1',
  type: 'USER_REGISTERED',
  status: 'FAILED',
  attempts: 10,
  createdAt: new Date('2027-01-01T00:00:00.000Z'),
  processedAt: null,
};

describe('AdminEmailService templates and test sends', () => {
  it('lists known templates, renders a sample preview, and rejects unknown template types', () => {
    const { service } = makeService();
    const templates = service.listTemplates();
    expect(templates.types).toEqual(
      expect.arrayContaining(['USER_REGISTERED', 'PROMOTION_OCCASION', 'ORDER_CREATED', 'PASSWORD_RESET']),
    );
    expect(templates.trackedTypes).toEqual(expect.arrayContaining(['USER_REGISTERED', 'PROMOTION_OCCASION']));

    const preview = service.preview('USER_REGISTERED');
    expect(preview.type).toBe('USER_REGISTERED');
    expect(preview.subject).toContain('Chào mừng');
    expect(preview.html).toContain('WELCOME500');
    expect(preview.text.length).toBeGreaterThan(20);

    expect(() => service.preview('UNKNOWN_TYPE')).toThrow(BadRequestException);
    expect(() => service.preview('UNKNOWN_TYPE')).toThrow(EMAIL_CENTER_ERRORS.templateUnknown);
  });

  it('sends a test email through the configured sender, audits without recipient PII, and rejects bad addresses', async () => {
    const { service, notifications, audit, tx } = makeService();
    const result = await service.testSend('admin-1', 'PROMOTION_OCCASION', '  admin@example.vn  ');
    expect(result).toEqual({ ok: true, type: 'PROMOTION_OCCASION', provider: 'smtp', skipped: false });
    expect(notifications.sendTestEmail).toHaveBeenCalledWith(
      'admin@example.vn',
      expect.objectContaining({
        subject: expect.stringContaining('Tết'),
        html: expect.stringContaining('TET5PERCENT'),
        text: expect.any(String),
        idempotencyKey: expect.stringMatching(/^email-test\//),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'EMAIL_TEMPLATE_TEST_SENT',
        resource: 'EmailTemplate',
        resourceId: 'PROMOTION_OCCASION',
        meta: expect.objectContaining({ templateType: 'PROMOTION_OCCASION', provider: 'smtp', skipped: false }),
      }),
    );
    expect(JSON.stringify(audit.record.mock.calls[0][1])).not.toContain('admin@example.vn');

    notifications.sendTestEmail.mockResolvedValueOnce({ provider: 'noop', skipped: true });
    await expect(service.testSend('admin-1', 'USER_REGISTERED', 'admin@example.vn')).resolves.toMatchObject({
      skipped: true,
      provider: 'noop',
    });

    await expect(service.testSend('admin-1', 'USER_REGISTERED', 'not-an-email')).rejects.toThrow(
      EMAIL_CENTER_ERRORS.recipientInvalid,
    );
    expect(notifications.sendTestEmail).toHaveBeenCalledTimes(2);
  });
});

describe('AdminEmailService outbox operations', () => {
  it('lists email outbox rows with strict paging/filter validation, summary counts and no payload selection', async () => {
    const { service, outboxEvent } = makeService();
    outboxEvent.findMany.mockResolvedValue([outboxRow]);
    outboxEvent.count.mockResolvedValue(26);
    outboxEvent.groupBy.mockResolvedValue([
      { status: 'FAILED', _count: { _all: 2 } },
      { status: 'PROCESSED', _count: { _all: 24 } },
    ]);

    const result = await service.listOutbox({ status: 'FAILED', type: 'USER_REGISTERED', page: '2', limit: '10' });
    expect(outboxEvent.findMany).toHaveBeenCalledWith({
      where: { type: 'USER_REGISTERED', status: 'FAILED' },
      select: { id: true, type: true, status: true, attempts: true, createdAt: true, processedAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 10,
      take: 10,
    });
    expect(result.data).toEqual([outboxRow]);
    expect(result.meta).toMatchObject({ page: 2, limit: 10, total: 26, pages: 3, hasNext: true });
    expect(result.summary).toEqual({ PENDING: 0, PROCESSING: 0, PROCESSED: 24, FAILED: 2 });

    await expect(service.listOutbox({ status: 'BOGUS' })).rejects.toThrow(EMAIL_CENTER_ERRORS.statusInvalid);
    await expect(service.listOutbox({ type: 'BOGUS' })).rejects.toThrow(EMAIL_CENTER_ERRORS.typeInvalid);
    await expect(service.listOutbox({ page: '0' })).rejects.toThrow(BadRequestException);
    await expect(service.listOutbox({ limit: '101' })).rejects.toThrow(BadRequestException);
  });

  it('retries one FAILED email event atomically and audits it, rejecting non-failed/missing/non-email rows', async () => {
    const { service, outboxEvent, audit, tx } = makeService();
    outboxEvent.findUnique.mockResolvedValue(outboxRow);
    outboxEvent.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.retryOutbox('admin-1', ' evt-1 ');
    expect(result).toMatchObject({ id: 'evt-1', status: 'PENDING', attempts: 0, processedAt: null });
    expect(outboxEvent.updateMany).toHaveBeenCalledWith({
      where: { id: 'evt-1', status: 'FAILED' },
      data: { status: 'PENDING', attempts: 0, processedAt: null },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actorId: 'admin-1', action: 'EMAIL_OUTBOX_RETRIED', resourceId: 'evt-1' }),
    );

    outboxEvent.findUnique.mockResolvedValue({ ...outboxRow, status: 'PROCESSED' });
    await expect(service.retryOutbox('admin-1', 'evt-1')).rejects.toBeInstanceOf(ConflictException);
    outboxEvent.findUnique.mockResolvedValue({ ...outboxRow, type: 'SOME_UNKNOWN_TYPE' });
    await expect(service.retryOutbox('admin-1', 'evt-1')).rejects.toThrow(EMAIL_CENTER_ERRORS.outboxNotEmail);
    outboxEvent.findUnique.mockResolvedValue({ ...outboxRow, type: 'PASSWORD_RESET' });
    await expect(service.retryOutbox('admin-1', 'evt-1')).rejects.toThrow(EMAIL_CENTER_ERRORS.outboxNotEmail);
    outboxEvent.findUnique.mockResolvedValue(null);
    await expect(service.retryOutbox('admin-1', 'missing')).rejects.toBeInstanceOf(NotFoundException);

    outboxEvent.findUnique.mockResolvedValue(outboxRow);
    outboxEvent.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.retryOutbox('admin-1', 'evt-1')).rejects.toThrow(EMAIL_CENTER_ERRORS.outboxRetryConflict);
  });

  it('bulk-retries at most 100 failed email events and skips audit when nothing failed', async () => {
    const { service, outboxEvent, audit, tx } = makeService();
    outboxEvent.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    outboxEvent.updateMany.mockResolvedValue({ count: 2 });
    await expect(service.retryAllFailed('admin-1')).resolves.toEqual({ retried: 2 });
    expect(outboxEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'FAILED' }), take: 100 }),
    );
    expect(outboxEvent.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] }, status: 'FAILED' },
      data: { status: 'PENDING', attempts: 0, processedAt: null },
    });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actorId: 'admin-1', action: 'EMAIL_OUTBOX_RETRY_BULK' }),
    );

    outboxEvent.findMany.mockResolvedValue([]);
    audit.record.mockClear();
    await expect(service.retryAllFailed('admin-1')).resolves.toEqual({ retried: 0 });
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('AdminEmailService analytics', () => {
  it('computes sent/unique-open/unique-click rates and top links from bounded engagement rows', async () => {
    const { service, outboxEvent, emailEngagementEvent } = makeService();
    outboxEvent.groupBy.mockResolvedValue([
      { type: 'PROMOTION_OCCASION', status: 'PROCESSED', _count: { _all: 2 } },
      { type: 'USER_REGISTERED', status: 'PROCESSED', _count: { _all: 2 } },
    ]);
    const link = 'https://lacviet-ev.vercel.app/vehicles?utm_source=email';
    emailEngagementEvent.findMany.mockResolvedValue([
      { eventType: 'PROMOTION_OCCASION', eventId: 'e1', kind: 'OPEN', targetUrl: null },
      { eventType: 'PROMOTION_OCCASION', eventId: 'e1', kind: 'OPEN', targetUrl: null },
      { eventType: 'PROMOTION_OCCASION', eventId: 'e1', kind: 'CLICK', targetUrl: link },
      { eventType: 'USER_REGISTERED', eventId: 'e2', kind: 'OPEN', targetUrl: null },
      { eventType: 'USER_REGISTERED', eventId: 'e2', kind: 'CLICK', targetUrl: link },
      { eventType: 'PROMOTION_OCCASION', eventId: 'e3', kind: 'CLICK', targetUrl: link },
      { eventType: 'UNKNOWN', eventId: 'e4', kind: 'OPEN', targetUrl: null },
    ]);

    const result = await service.analytics('30');
    expect(result.windowDays).toBe(30);
    expect(result.sent).toBe(4);
    expect(result.openedUnique).toBe(2);
    expect(result.clickedUnique).toBe(3);
    expect(result.openRateBps).toBe(5000);
    expect(result.clickRateBps).toBe(7500);
    expect(result.byType).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'PROMOTION_OCCASION',
          sent: 2,
          openedUnique: 1,
          openedTotal: 2,
          clickedUnique: 2,
          clickedTotal: 2,
          openRateBps: 5000,
          clickRateBps: 10000,
        }),
        expect.objectContaining({
          type: 'USER_REGISTERED',
          sent: 2,
          openedUnique: 1,
          clickedUnique: 1,
        }),
      ]),
    );
    expect(result.topLinks).toEqual([{ url: link, clicks: 3 }]);
    expect(result.truncated).toBe(false);

    await expect(service.analytics('abc')).rejects.toThrow(EMAIL_CENTER_ERRORS.daysInvalid);
    await expect(service.analytics('181')).rejects.toThrow(EMAIL_CENTER_ERRORS.daysInvalid);
    await expect(service.analytics('0')).rejects.toThrow(EMAIL_CENTER_ERRORS.daysInvalid);
  });
});
