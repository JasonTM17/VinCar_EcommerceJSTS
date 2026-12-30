import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LEAD_DEDUPE_WINDOW_MS } from './leads.constants';
import { LeadsService, parseLeadAdminQuery } from './leads.service';
import type { CreateLeadDto } from './leads.dto';

function makePrisma() {
  const prisma: Record<string, any> = {
    vehicleModel: { findUnique: jest.fn() },
    chatSession: { findUnique: jest.fn() },
    dealer: { findUnique: jest.fn() },
    chatLead: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return prisma;
}

function makeService() {
  const prisma = makePrisma();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new LeadsService(prisma as never, audit as never);
  return { prisma, audit, service };
}

async function expectBad(promise: Promise<unknown>, code: string): Promise<BadRequestException> {
  const error: unknown = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect(JSON.stringify((error as BadRequestException).getResponse())).toContain(code);
  return error as BadRequestException;
}

function baseDto(overrides: Record<string, unknown> = {}): CreateLeadDto {
  return {
    name: 'Nguyễn Văn An',
    phone: '+84 912 345 678',
    consent: true,
    ...overrides,
  } as CreateLeadDto;
}

const baseAdminRow = {
  id: 'lead-1',
  name: 'Nguyễn Văn An',
  phone: '+84 912 345 678',
  email: 'customer@example.test',
  message: 'Tôi muốn tư vấn VFe 5',
  modelSlug: 'vf-5',
  modelName: 'VFe 5',
  status: 'NEW',
  dealerId: null,
  dealer: null,
  note: null,
  contactedAt: null,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
  userId: null,
  sessionId: 'sess_12345678',
};

describe('LeadsService.submit', () => {
  it('normalizes a full guest lead, validates published model + guest session and audits without PII', async () => {
    const { prisma, audit, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ slug: 'vf-5', name: 'VFe 5', status: 'PUBLISHED' });
    prisma.chatSession.findUnique.mockResolvedValue({ id: 'sess_12345678', userId: null });
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-1' });

    const result = await service.submit(
      baseDto({
        name: '  Nguyễn   Văn An  ',
        phone: '  +84  912   345 678  ',
        email: '  Customer@Example.TEST  ',
        message: '  Tôi   muốn   tư vấn  ',
        modelSlug: ' vf-5 ',
        sessionId: ' sess_12345678 ',
      }),
      null,
    );

    expect(result).toEqual({ status: 'NEW', already: false });
    expect(JSON.stringify(result)).not.toContain('912');
    expect(prisma.vehicleModel.findUnique).toHaveBeenCalledWith({
      where: { slug: 'vf-5' },
      select: { slug: true, name: true, status: true },
    });
    expect(prisma.chatSession.findUnique).toHaveBeenCalledWith({
      where: { id: 'sess_12345678' },
      select: { id: true, userId: true },
    });

    // Advisory lock is acquired inside the transaction before the exact dedupe query.
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    const [sqlParts, lockKeyArg] = prisma.$executeRaw.mock.calls[0];
    expect(sqlParts.join('?')).toBe('SELECT pg_advisory_xact_lock(hashtext(?))');
    expect(lockKeyArg).toBe('chat-lead:84912345678:vf-5');

    const findFirstArg = prisma.chatLead.findFirst.mock.calls[0][0];
    expect(findFirstArg).toEqual({
      where: {
        phoneKey: '84912345678',
        modelSlug: 'vf-5',
        status: { in: ['NEW', 'CONTACTED'] },
        createdAt: { gte: expect.any(Date) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    const since: Date = findFirstArg.where.createdAt.gte;
    expect(Math.abs(since.getTime() - (Date.now() - LEAD_DEDUPE_WINDOW_MS))).toBeLessThan(5_000);
    expect(prisma.chatLead.findMany).not.toHaveBeenCalled();

    expect(prisma.chatLead.create).toHaveBeenCalledWith({
      data: {
        sessionId: 'sess_12345678',
        userId: null,
        name: 'Nguyễn Văn An',
        phone: '+84 912 345 678',
        phoneKey: '84912345678',
        email: 'customer@example.test',
        message: 'Tôi muốn tư vấn',
        modelSlug: 'vf-5',
        modelName: 'VFe 5',
        status: 'NEW',
        consent: true,
      },
      select: { id: true },
    });
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      actorId: null,
      action: 'CHAT_LEAD_CREATED',
      resource: 'ChatLead',
      resourceId: 'lead-1',
      meta: { modelSlug: 'vf-5', hasEmail: true, hasMessage: true, linkedAccount: false },
    });
    const auditPayload = JSON.stringify(audit.record.mock.calls[0][1]);
    expect(auditPayload).not.toContain('912');
    expect(auditPayload).not.toContain('@');
    expect(auditPayload).not.toContain('Nguyễn');
    expect(auditPayload).not.toContain('Tôi muốn');
  });

  it('creates a minimal guest lead with null optionals, canonical phoneKey and no absent model/session lookups', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-2' });

    await expect(service.submit(baseDto({ phone: '0912345678' }))).resolves.toEqual({
      status: 'NEW',
      already: false,
    });

    expect(prisma.vehicleModel.findUnique).not.toHaveBeenCalled();
    expect(prisma.chatSession.findUnique).not.toHaveBeenCalled();
    expect(prisma.$executeRaw.mock.calls[0][1]).toBe('chat-lead:84912345678:');
    expect(prisma.chatLead.findFirst).toHaveBeenCalledWith({
      where: {
        phoneKey: '84912345678',
        modelSlug: null,
        status: { in: ['NEW', 'CONTACTED'] },
        createdAt: { gte: expect.any(Date) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    expect(prisma.chatLead.findMany).not.toHaveBeenCalled();
    expect(prisma.chatLead.create).toHaveBeenCalledWith({
      data: {
        sessionId: null,
        userId: null,
        name: 'Nguyễn Văn An',
        phone: '0912345678',
        phoneKey: '84912345678',
        email: null,
        message: null,
        modelSlug: null,
        modelName: null,
        status: 'NEW',
        consent: true,
      },
      select: { id: true },
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: null,
        meta: { modelSlug: null, hasEmail: false, hasMessage: false, linkedAccount: false },
      }),
    );
  });

  it('links a signed-in caller by verified user id regardless of submitted email and stores submitted email only', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-3' });

    await service.submit(
      baseDto({ phone: '0912345678', email: 'Other@Example.TEST' }),
      { sub: 'user-1', email: 'account@example.test' },
    );

    expect(prisma.chatLead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 'user-1', email: 'other@example.test' }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: 'user-1',
        meta: { modelSlug: null, hasEmail: true, hasMessage: false, linkedAccount: true },
      }),
    );
  });

  it('does not fabricate email from the verified auth account when the body omits it', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-4' });

    await service.submit(baseDto({ phone: '0912345678' }), { sub: 'user-2', email: 'account@example.test' });

    expect(prisma.chatLead.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: 'user-2', email: null }) }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: 'user-2',
        meta: { modelSlug: null, hasEmail: false, hasMessage: false, linkedAccount: true },
      }),
    );
  });

  it('treats an auth object without a usable sub as a guest', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-5' });

    await service.submit(baseDto({ phone: '0912345678' }), { sub: '' });

    expect(prisma.chatLead.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ userId: null }) }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: null,
        meta: { modelSlug: null, hasEmail: false, hasMessage: false, linkedAccount: false },
      }),
    );
  });

  it('absorbs a duplicate open lead within 24h via the exact trusted phoneKey lookup without creating, auditing or leaking the row', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue({ id: 'existing-lead-id' });

    const result = await service.submit(baseDto({ phone: '  +84 912-345-678  ' }));

    expect(result).toEqual({ status: 'NEW', already: true });
    const resultJson = JSON.stringify(result);
    expect(resultJson).not.toContain('existing-lead-id');
    expect(resultJson).not.toContain('QUALIFIED');
    expect(resultJson).not.toContain('912');
    expect(prisma.$executeRaw.mock.calls[0][1]).toBe('chat-lead:84912345678:');
    expect(prisma.chatLead.findFirst).toHaveBeenCalledWith({
      where: {
        phoneKey: '84912345678',
        modelSlug: null,
        status: { in: ['NEW', 'CONTACTED'] },
        createdAt: { gte: expect.any(Date) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    expect(prisma.chatLead.findMany).not.toHaveBeenCalled();
    expect(prisma.chatLead.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('treats +84 and leading-0 phone inputs as the same dedupe key', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue({ id: 'lead-existing' });

    for (const phone of ['0901234567', '+84 901 234 567', '0901.234.567']) {
      await expect(service.submit(baseDto({ phone }))).resolves.toEqual({
        status: 'NEW',
        already: true,
      });
      expect(prisma.chatLead.findFirst).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ phoneKey: '84901234567', modelSlug: null }),
        }),
      );
      expect(prisma.$executeRaw.mock.calls.at(-1)?.[1]).toBe('chat-lead:84901234567:');
    }
    expect(prisma.chatLead.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('acquires the advisory lock before the dedupe query', async () => {
    const { prisma, service } = makeService();
    const order: string[] = [];
    prisma.$executeRaw.mockImplementation(async () => {
      order.push('lock');
      return [];
    });
    prisma.chatLead.findFirst.mockImplementation(async () => {
      order.push('findFirst');
      return null;
    });
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-order' });

    await service.submit(baseDto({ phone: '0912345678' }));
    expect(order).toEqual(['lock', 'findFirst']);
  });

  it('creates a new lead when the exact lookup finds no recent active duplicate, with modelSlug in the lock key and where', async () => {
    const { prisma, audit, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ slug: 'vf-5', name: 'VFe 5', status: 'PUBLISHED' });
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-6' });

    await expect(service.submit(baseDto({ modelSlug: 'vf-5' }))).resolves.toEqual({
      status: 'NEW',
      already: false,
    });
    expect(prisma.$executeRaw.mock.calls[0][1]).toBe('chat-lead:84912345678:vf-5');
    expect(prisma.chatLead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ phoneKey: '84912345678', modelSlug: 'vf-5' }),
      }),
    );
    expect(prisma.chatLead.create).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);

    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-6b' });
    await expect(service.submit(baseDto({ phone: '0912345678', modelSlug: 'vf-9' }))).resolves.toEqual({
      status: 'NEW',
      already: false,
    });
    expect(prisma.$executeRaw.mock.calls[1][1]).toBe('chat-lead:84912345678:vf-9');
    expect(prisma.chatLead.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ phoneKey: '84912345678', modelSlug: 'vf-9' }),
      }),
    );
  });

  it('allows a new lead when the only matching row is older than the 24h window', async () => {
    const { prisma, audit, service } = makeService();
    const oldLead = {
      id: 'old-lead',
      createdAt: new Date(Date.now() - LEAD_DEDUPE_WINDOW_MS - 60_000),
    };
    prisma.chatLead.findFirst.mockImplementation(async (args: any) => {
      const gte: Date = args.where.createdAt.gte;
      return oldLead.createdAt >= gte ? { id: oldLead.id } : null;
    });
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-new' });

    await expect(service.submit(baseDto({ phone: '0912345678' }))).resolves.toEqual({
      status: 'NEW',
      already: false,
    });
    const where = prisma.chatLead.findFirst.mock.calls[0][0].where;
    expect(where.createdAt.gte.getTime()).toBeGreaterThan(oldLead.createdAt.getTime());
    expect(prisma.chatLead.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ phoneKey: '84912345678' }) }),
    );
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('rejects unknown or unpublished models with the generic LEAD_MODEL_INVALID error and no writes', async () => {
    const { prisma, audit, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue(null);
    const missing = await expectBad(service.submit(baseDto({ modelSlug: 'missing-model' })), 'LEAD_MODEL_INVALID');
    expect(JSON.stringify(missing.getResponse())).toContain(
      'LEAD_MODEL_INVALID: Mẫu xe quan tâm không hợp lệ.',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.chatLead.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();

    prisma.vehicleModel.findUnique.mockResolvedValue({ slug: 'draft-model', name: 'Nháp', status: 'DRAFT' });
    await expectBad(service.submit(baseDto({ modelSlug: 'draft-model' })), 'LEAD_MODEL_INVALID');
    expect(prisma.chatLead.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects missing, foreign or malformed chat sessions with generic LEAD_SESSION_INVALID', async () => {
    const { prisma, audit, service } = makeService();

    prisma.chatSession.findUnique.mockResolvedValue(null);
    await expectBad(
      service.submit(baseDto({ sessionId: 'sess_missing1' }), { sub: 'user-1' }),
      'LEAD_SESSION_INVALID',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();

    prisma.chatSession.findUnique.mockResolvedValue({ id: 'sess_foreign1', userId: 'user-2' });
    await expectBad(
      service.submit(baseDto({ sessionId: 'sess_foreign1' }), { sub: 'user-1' }),
      'LEAD_SESSION_INVALID',
    );

    // A guest cannot attach a session bound to an account.
    await expectBad(
      service.submit(baseDto({ sessionId: 'sess_foreign1' }), null),
      'LEAD_SESSION_INVALID',
    );

    prisma.chatSession.findUnique.mockClear();
    await expectBad(service.submit(baseDto({ sessionId: 'short' })), 'LEAD_SESSION_INVALID');
    expect(prisma.chatSession.findUnique).not.toHaveBeenCalled();
    expect(prisma.chatLead.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('attaches a session owned by the signed-in caller and a guest session to a signed-in caller', async () => {
    const { prisma, service } = makeService();
    prisma.chatSession.findUnique.mockResolvedValue({ id: 'sess_owned123', userId: 'user-1' });
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-7' });

    await expect(
      service.submit(baseDto({ phone: '0912345678', sessionId: 'sess_owned123' }), { sub: 'user-1' }),
    ).resolves.toEqual({ status: 'NEW', already: false });
    expect(prisma.chatLead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sessionId: 'sess_owned123', userId: 'user-1' }),
      }),
    );

    prisma.chatSession.findUnique.mockResolvedValue({ id: 'sess_guest123', userId: null });
    prisma.chatLead.findFirst.mockResolvedValue(null);
    prisma.chatLead.create.mockResolvedValue({ id: 'lead-8' });
    await expect(
      service.submit(baseDto({ phone: '0912345679', sessionId: 'sess_guest123' }), { sub: 'user-2' }),
    ).resolves.toEqual({ status: 'NEW', already: false });
    expect(prisma.chatLead.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sessionId: 'sess_guest123', userId: 'user-2' }),
      }),
    );
  });

  it.each([false, undefined, 'true', 1, 0, null])(
    'rejects non-true consent %p at the service boundary before any DB work',
    async (consent) => {
      const { prisma, audit, service } = makeService();
      await expectBad(service.submit(baseDto({ consent })), 'LEAD_CONSENT_REQUIRED');
      expect(prisma.vehicleModel.findUnique).not.toHaveBeenCalled();
      expect(prisma.chatSession.findUnique).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.chatLead.create).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );

  it.each([
    { field: 'name', value: '', code: 'LEAD_NAME_INVALID' },
    { field: 'name', value: ' A ', code: 'LEAD_NAME_INVALID' },
    { field: 'name', value: 'n'.repeat(101), code: 'LEAD_NAME_INVALID' },
    { field: 'name', value: 123, code: 'LEAD_NAME_INVALID' },
    { field: 'phone', value: '', code: 'LEAD_PHONE_INVALID' },
    { field: 'phone', value: '1234567', code: 'LEAD_PHONE_INVALID' },
    { field: 'phone', value: '1234567890123456', code: 'LEAD_PHONE_INVALID' },
    { field: 'phone', value: '0912-abc', code: 'LEAD_PHONE_INVALID' },
    { field: 'phone', value: '1'.repeat(31), code: 'LEAD_PHONE_INVALID' },
    { field: 'phone', value: 912345678, code: 'LEAD_PHONE_INVALID' },
    { field: 'email', value: 'not-an-email', code: 'LEAD_EMAIL_INVALID' },
    { field: 'email', value: null, code: 'LEAD_EMAIL_INVALID' },
    { field: 'email', value: 123, code: 'LEAD_EMAIL_INVALID' },
    { field: 'email', value: `${'a'.repeat(320)}@b.co`, code: 'LEAD_EMAIL_INVALID' },
    { field: 'message', value: 'm'.repeat(1001), code: 'LEAD_MESSAGE_INVALID' },
    { field: 'message', value: 123, code: 'LEAD_MESSAGE_INVALID' },
    { field: 'modelSlug', value: 'VF-5', code: 'LEAD_MODEL_INVALID' },
    { field: 'modelSlug', value: 'bad slug', code: 'LEAD_MODEL_INVALID' },
    { field: 'modelSlug', value: '', code: 'LEAD_MODEL_INVALID' },
    { field: 'modelSlug', value: null, code: 'LEAD_MODEL_INVALID' },
    { field: 'modelSlug', value: 123, code: 'LEAD_MODEL_INVALID' },
    { field: 'sessionId', value: 'short', code: 'LEAD_SESSION_INVALID' },
    { field: 'sessionId', value: 'bad session', code: 'LEAD_SESSION_INVALID' },
    { field: 'sessionId', value: null, code: 'LEAD_SESSION_INVALID' },
    { field: 'sessionId', value: 123, code: 'LEAD_SESSION_INVALID' },
  ])('rejects invalid $field at the service boundary with $code', async ({ field, value, code }) => {
    const { prisma, audit, service } = makeService();
    await expectBad(service.submit(baseDto({ [field]: value })), code);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.chatLead.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('accepts permitted phone punctuation, normalizes whitespace and stores the canonical phoneKey', async () => {
    const { prisma, service } = makeService();
    prisma.chatLead.findFirst.mockResolvedValue(null);
    for (const phone of ['+84 (912) 345-678', '0912.345.678', '0912 345 678', '0912345678']) {
      prisma.chatLead.create.mockResolvedValue({ id: `lead-${phone.length}` });
      await expect(service.submit(baseDto({ phone }))).resolves.toEqual({ status: 'NEW', already: false });
      expect(prisma.chatLead.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ phone, phoneKey: '84912345678' }),
        }),
      );
    }
  });
});

describe('parseLeadAdminQuery / LeadsService.list', () => {
  const adminRow = {
    ...baseAdminRow,
    id: 'lead-2',
    name: 'Trần Thị Bích',
    phone: '0938 111 222',
    email: 'bich@example.test',
    message: 'Tư vấn bản cao cấp',
    modelSlug: 'vf-9',
    modelName: 'VFe 9',
    status: 'CONTACTED',
    dealerId: 'dealer-1',
    dealer: { name: 'Lạc Việt EV Q1' },
    note: 'Đã gọi lần 1',
    contactedAt: new Date('2026-12-02T03:00:00.000Z'),
    updatedAt: new Date('2026-12-02T03:00:00.000Z'),
    userId: 'user-1',
  };

  it('parses valid filters and applies strict bounds/defaults', () => {
    expect(parseLeadAdminQuery({ status: 'QUALIFIED', q: '  Nguyễn  ', page: '3', limit: '100' })).toEqual({
      status: 'QUALIFIED',
      q: 'Nguyễn',
      page: 3,
      limit: 100,
    });
    expect(parseLeadAdminQuery({})).toEqual({ status: undefined, q: undefined, page: 1, limit: 25 });
    expect(parseLeadAdminQuery({ status: '  ', q: '   ', page: '', limit: '' })).toEqual({
      status: undefined,
      q: undefined,
      page: 1,
      limit: 25,
    });
    expect(parseLeadAdminQuery({ page: '1000000', limit: '1' })).toEqual({
      status: undefined,
      q: undefined,
      page: 1_000_000,
      limit: 1,
    });
    expect(parseLeadAdminQuery({ q: 'q'.repeat(80) }).q).toBe('q'.repeat(80));
  });

  it.each([
    { input: { status: 'PENDING' }, code: 'LEAD_STATUS_INVALID' },
    { input: { status: 'new' }, code: 'LEAD_STATUS_INVALID' },
    { input: { status: ['NEW'] }, code: 'LEAD_STATUS_INVALID' },
    { input: { q: 123 }, code: 'LEAD_QUERY_INVALID' },
    { input: { q: ['an'] }, code: 'LEAD_QUERY_INVALID' },
    { input: { q: 'q'.repeat(81) }, code: 'LEAD_QUERY_INVALID' },
    { input: { page: '0' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { page: '1000001' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { page: '1.5' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { page: 'abc' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { page: 1 }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { limit: '0' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { limit: '101' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { limit: 'abc' }, code: 'LEAD_PAGINATION_INVALID' },
    { input: { limit: ['10'] }, code: 'LEAD_PAGINATION_INVALID' },
  ])('rejects invalid query $input with $code', ({ input, code }) => {
    let error: unknown;
    try {
      parseLeadAdminQuery(input);
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain(code);
  });

  it('filters, paginates deterministically, serializes admin rows and returns global summary counts', async () => {
    const { prisma, service } = makeService();
    prisma.chatLead.findMany.mockResolvedValue([adminRow]);
    prisma.chatLead.count.mockResolvedValue(4);
    prisma.chatLead.groupBy.mockResolvedValue([
      { status: 'NEW', _count: { _all: 5 } },
      { status: 'CONTACTED', _count: { _all: 4 } },
      { status: 'QUALIFIED', _count: { _all: 2 } },
      { status: 'CLOSED', _count: { _all: 1 } },
    ]);

    const result = await service.list({ status: 'CONTACTED', q: '  bích  ', page: '2', limit: '5' });
    const expectedWhere = {
      status: 'CONTACTED',
      OR: [
        { name: { contains: 'bích', mode: 'insensitive' } },
        { phone: { contains: 'bích', mode: 'insensitive' } },
        { email: { contains: 'bích', mode: 'insensitive' } },
      ],
    };
    expect(prisma.chatLead.findMany).toHaveBeenCalledWith({
      where: expectedWhere,
      select: expect.any(Object),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 5,
      take: 5,
    });
    const select = prisma.chatLead.findMany.mock.calls[0][0].select;
    expect(select).toEqual(
      expect.objectContaining({
        id: true,
        name: true,
        phone: true,
        email: true,
        message: true,
        modelSlug: true,
        modelName: true,
        status: true,
        dealerId: true,
        dealer: { select: { name: true } },
        note: true,
        contactedAt: true,
        createdAt: true,
        updatedAt: true,
        userId: true,
        sessionId: true,
      }),
    );
    expect(prisma.chatLead.count).toHaveBeenCalledWith({ where: expectedWhere });
    // Summary is global: groupBy is intentionally unfiltered by status/q/page.
    expect(prisma.chatLead.groupBy).toHaveBeenCalledWith({ by: ['status'], _count: { _all: true } });

    expect(result).toEqual({
      data: [
        {
          id: 'lead-2',
          name: 'Trần Thị Bích',
          phone: '0938 111 222',
          email: 'bich@example.test',
          message: 'Tư vấn bản cao cấp',
          modelSlug: 'vf-9',
          modelName: 'VFe 9',
          status: 'CONTACTED',
          dealerId: 'dealer-1',
          dealerName: 'Lạc Việt EV Q1',
          note: 'Đã gọi lần 1',
          contactedAt: new Date('2026-12-02T03:00:00.000Z'),
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
          updatedAt: new Date('2026-12-02T03:00:00.000Z'),
          linkedAccount: true,
          sessionId: 'sess_12345678',
        },
      ],
      meta: { page: 2, limit: 5, total: 4, pages: 1 },
      summary: { total: 12, new: 5, contacted: 4, qualified: 2, closed: 1 },
    });
    const data = result.data[0] as Record<string, unknown>;
    expect(data).not.toHaveProperty('userId');
    expect(data).not.toHaveProperty('dealer');
    expect(data).not.toHaveProperty('user');
  });

  it('defaults pagination, zero-fills empty summary and omits filters for blank query', async () => {
    const { prisma, service } = makeService();
    prisma.chatLead.findMany.mockResolvedValue([]);
    prisma.chatLead.count.mockResolvedValue(0);
    prisma.chatLead.groupBy.mockResolvedValue([]);

    const result = await service.list({});
    expect(prisma.chatLead.findMany).toHaveBeenCalledWith({
      where: {},
      select: expect.any(Object),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 25,
    });
    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 25, total: 0, pages: 0 },
      summary: { total: 0, new: 0, contacted: 0, qualified: 0, closed: 0 },
    });
  });

  it('supports status-only and q-only filters and zero-fills absent statuses', async () => {
    const { prisma, service } = makeService();
    prisma.chatLead.findMany.mockResolvedValue([]);
    prisma.chatLead.count.mockResolvedValue(2);
    prisma.chatLead.groupBy.mockResolvedValue([{ status: 'NEW', _count: { _all: 2 } }]);

    const byStatus = await service.list({ status: 'NEW', page: '1', limit: '1' });
    expect(prisma.chatLead.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { status: 'NEW' }, skip: 0, take: 1 }),
    );
    expect(byStatus.summary).toEqual({ total: 2, new: 2, contacted: 0, qualified: 0, closed: 0 });
    expect(byStatus.meta).toEqual({ page: 1, limit: 1, total: 2, pages: 2 });

    await service.list({ q: ' 0912 ' });
    expect(prisma.chatLead.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { name: { contains: '0912', mode: 'insensitive' } },
            { phone: { contains: '0912', mode: 'insensitive' } },
            { email: { contains: '0912', mode: 'insensitive' } },
          ],
        },
      }),
    );
  });

  it('serializes a guest lead with no dealer as linkedAccount false / dealerName null', async () => {
    const { prisma, service } = makeService();
    prisma.chatLead.findMany.mockResolvedValue([baseAdminRow]);
    prisma.chatLead.count.mockResolvedValue(1);
    prisma.chatLead.groupBy.mockResolvedValue([{ status: 'NEW', _count: { _all: 1 } }]);

    const result = await service.list({});
    expect(result.data[0]).toEqual({
      id: 'lead-1',
      name: 'Nguyễn Văn An',
      phone: '+84 912 345 678',
      email: 'customer@example.test',
      message: 'Tôi muốn tư vấn VFe 5',
      modelSlug: 'vf-5',
      modelName: 'VFe 5',
      status: 'NEW',
      dealerId: null,
      dealerName: null,
      note: null,
      contactedAt: null,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      linkedAccount: false,
      sessionId: 'sess_12345678',
    });
  });
});

describe('LeadsService.update', () => {
  it('rejects an empty update body with LEAD_UPDATE_EMPTY before opening a transaction', async () => {
    const { prisma, audit, service } = makeService();
    await expectBad(service.update('admin-1', 'lead-1', {}), 'LEAD_UPDATE_EMPTY');
    await expectBad(
      service.update('admin-1', 'lead-1', { status: undefined, note: undefined, dealerId: undefined }),
      'LEAD_UPDATE_EMPTY',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.chatLead.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects invalid status/note/dealerId at the service boundary before opening a transaction', async () => {
    const { prisma, service } = makeService();
    await expectBad(service.update('admin-1', 'lead-1', { status: 'PENDING' as never }), 'LEAD_STATUS_INVALID');
    await expectBad(service.update('admin-1', 'lead-1', { status: null as never }), 'LEAD_STATUS_INVALID');
    await expectBad(service.update('admin-1', 'lead-1', { note: 'n'.repeat(1001) }), 'LEAD_NOTE_INVALID');
    await expectBad(service.update('admin-1', 'lead-1', { note: 123 as never }), 'LEAD_NOTE_INVALID');
    await expectBad(service.update('admin-1', 'lead-1', { dealerId: 'bad id' }), 'LEAD_DEALER_INVALID');
    await expectBad(service.update('admin-1', 'lead-1', { dealerId: 123 as never }), 'LEAD_DEALER_INVALID');
    await expectBad(
      service.update('admin-1', 'lead-1', { dealerId: 'd'.repeat(65) }),
      'LEAD_DEALER_INVALID',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns 404 LEAD_NOT_FOUND for a missing lead without updating or auditing', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue(null);

    const error: unknown = await service.update('admin-1', 'missing', { status: 'CONTACTED' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(NotFoundException);
    expect(JSON.stringify((error as NotFoundException).getResponse())).toContain('LEAD_NOT_FOUND');
    expect(prisma.dealer.findUnique).not.toHaveBeenCalled();
    expect(prisma.chatLead.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('stamps contactedAt on first transition to CONTACTED and audits without PII', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue(baseAdminRow);
    const contactedAt = new Date('2026-12-03T04:00:00.000Z');
    prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, status: 'CONTACTED', contactedAt });

    const result = await service.update('admin-1', 'lead-1', { status: 'CONTACTED' });

    expect(prisma.chatLead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      data: { status: 'CONTACTED', contactedAt: expect.any(Date) },
      select: expect.any(Object),
    });
    expect(audit.record).toHaveBeenCalledWith(prisma, {
      actorId: 'admin-1',
      action: 'CHAT_LEAD_UPDATED',
      resource: 'ChatLead',
      resourceId: 'lead-1',
      meta: { statusFrom: 'NEW', statusTo: 'CONTACTED', hasNote: false, dealerId: null },
    });
    const auditPayload = JSON.stringify(audit.record.mock.calls[0][1]);
    expect(auditPayload).not.toContain('912');
    expect(auditPayload).not.toContain('@');
    expect(auditPayload).not.toContain('Nguyễn');
    expect(result).toEqual(
      expect.objectContaining({
        id: 'lead-1',
        status: 'CONTACTED',
        contactedAt,
        dealerName: null,
        linkedAccount: false,
      }),
    );
    expect(result).not.toHaveProperty('userId');
  });

  it('keeps an existing contactedAt on later CONTACTED updates and does not set it for other statuses', async () => {
    const { prisma, audit, service } = makeService();
    const contactedAt = new Date('2026-12-02T09:30:00.000Z');
    prisma.chatLead.findUnique.mockResolvedValue({ ...baseAdminRow, status: 'CONTACTED', contactedAt });
    prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, status: 'CONTACTED', contactedAt });

    await service.update('admin-1', 'lead-1', { status: 'CONTACTED' });
    expect(prisma.chatLead.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { status: 'CONTACTED' } }),
    );

    prisma.chatLead.findUnique.mockResolvedValue({ ...baseAdminRow, status: 'NEW', contactedAt: null });
    prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, status: 'QUALIFIED', contactedAt: null });
    await service.update('admin-1', 'lead-1', { status: 'QUALIFIED' });
    expect(prisma.chatLead.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { status: 'QUALIFIED' } }),
    );
    expect(audit.record).toHaveBeenLastCalledWith(
      prisma,
      expect.objectContaining({
        meta: { statusFrom: 'NEW', statusTo: 'QUALIFIED', hasNote: false, dealerId: null },
      }),
    );
  });

  it('normalizes multiline notes, clears notes with empty string/null and audits hasNote', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue(baseAdminRow);

    prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, note: 'Gọi lại\n\nlần 2' });
    await service.update('admin-1', 'lead-1', { note: '  Gọi   lại\r\n\r\n\r\nlần 2  ' });
    expect(prisma.chatLead.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { note: 'Gọi lại\n\nlần 2' } }),
    );
    expect(audit.record).toHaveBeenLastCalledWith(
      prisma,
      expect.objectContaining({
        meta: { statusFrom: 'NEW', statusTo: 'NEW', hasNote: true, dealerId: null },
      }),
    );
    const auditPayload = JSON.stringify(audit.record.mock.calls[0][1]);
    expect(auditPayload).not.toContain('Gọi lại');

    for (const note of ['', '   ', null]) {
      prisma.chatLead.update.mockReset();
      prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, note: null });
      audit.record.mockClear();
      await service.update('admin-1', 'lead-1', { note });
      expect(prisma.chatLead.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { note: null } }),
      );
      expect(audit.record).toHaveBeenLastCalledWith(
        prisma,
        expect.objectContaining({
          meta: { statusFrom: 'NEW', statusTo: 'NEW', hasNote: false, dealerId: null },
        }),
      );
    }
  });

  it('validates an ACTIVE dealer, updates dealerId, returns dealerName and audits dealerId', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue(baseAdminRow);
    prisma.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    prisma.chatLead.update.mockResolvedValue({
      ...baseAdminRow,
      dealerId: 'dealer-1',
      dealer: { name: 'Lạc Việt EV Q1' },
    });

    const result = await service.update('admin-1', 'lead-1', { dealerId: 'dealer-1' });

    expect(prisma.dealer.findUnique).toHaveBeenCalledWith({
      where: { id: 'dealer-1' },
      select: { id: true, status: true },
    });
    expect(prisma.chatLead.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { dealerId: 'dealer-1' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'CHAT_LEAD_UPDATED',
        resource: 'ChatLead',
        resourceId: 'lead-1',
        meta: { statusFrom: 'NEW', statusTo: 'NEW', hasNote: false, dealerId: 'dealer-1' },
      }),
    );
    expect(result).toEqual(
      expect.objectContaining({ dealerId: 'dealer-1', dealerName: 'Lạc Việt EV Q1' }),
    );
  });

  it('rejects missing or non-ACTIVE dealers with generic LEAD_DEALER_INVALID and no writes', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue(baseAdminRow);

    prisma.dealer.findUnique.mockResolvedValue(null);
    const missing = await expectBad(
      service.update('admin-1', 'lead-1', { dealerId: 'dealer-missing' }),
      'LEAD_DEALER_INVALID',
    );
    expect(JSON.stringify(missing.getResponse())).toContain(
      'LEAD_DEALER_INVALID: Đại lý không hợp lệ.',
    );

    prisma.dealer.findUnique.mockResolvedValue({ id: 'dealer-2', status: 'SUSPENDED' });
    await expectBad(service.update('admin-1', 'lead-1', { dealerId: 'dealer-2' }), 'LEAD_DEALER_INVALID');

    expect(prisma.chatLead.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('clears dealerId with empty string or null without validating a dealer', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue({
      ...baseAdminRow,
      dealerId: 'dealer-1',
      dealer: { name: 'Lạc Việt EV Q1' },
    });
    prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, dealerId: null, dealer: null });

    for (const dealerId of ['', '   ', null]) {
      prisma.chatLead.update.mockClear();
      audit.record.mockClear();
      await service.update('admin-1', 'lead-1', { dealerId });
      expect(prisma.dealer.findUnique).not.toHaveBeenCalled();
      expect(prisma.chatLead.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { dealerId: null } }),
      );
      expect(audit.record).toHaveBeenLastCalledWith(
        prisma,
        expect.objectContaining({
          meta: { statusFrom: 'NEW', statusTo: 'NEW', hasNote: false, dealerId: null },
        }),
      );
    }
  });

  it('applies combined status/note/dealerId updates in one transaction and returns the serialized admin row', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue(baseAdminRow);
    prisma.dealer.findUnique.mockResolvedValue({ id: 'dealer-1', status: 'ACTIVE' });
    const now = new Date('2026-12-04T00:00:00.000Z');
    prisma.chatLead.update.mockResolvedValue({
      ...baseAdminRow,
      status: 'CONTACTED',
      note: 'Hẹn gọi chiều',
      dealerId: 'dealer-1',
      dealer: { name: 'Lạc Việt EV Hà Nội' },
      contactedAt: now,
      userId: 'user-1',
      updatedAt: now,
    });

    const result = await service.update('admin-1', 'lead-1', {
      status: 'CONTACTED',
      note: '  Hẹn   gọi chiều  ',
      dealerId: 'dealer-1',
    });

    expect(prisma.chatLead.update).toHaveBeenCalledWith({
      where: { id: 'lead-1' },
      data: {
        status: 'CONTACTED',
        note: 'Hẹn gọi chiều',
        dealerId: 'dealer-1',
        contactedAt: expect.any(Date),
      },
      select: expect.any(Object),
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: 'admin-1',
        meta: { statusFrom: 'NEW', statusTo: 'CONTACTED', hasNote: true, dealerId: 'dealer-1' },
      }),
    );
    expect(result).toEqual({
      id: 'lead-1',
      name: 'Nguyễn Văn An',
      phone: '+84 912 345 678',
      email: 'customer@example.test',
      message: 'Tôi muốn tư vấn VFe 5',
      modelSlug: 'vf-5',
      modelName: 'VFe 5',
      status: 'CONTACTED',
      dealerId: 'dealer-1',
      dealerName: 'Lạc Việt EV Hà Nội',
      note: 'Hẹn gọi chiều',
      contactedAt: now,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      updatedAt: now,
      linkedAccount: true,
      sessionId: 'sess_12345678',
    });
  });

  it('leaves omitted fields untouched and reports statusTo as existing status when no status is supplied', async () => {
    const { prisma, audit, service } = makeService();
    prisma.chatLead.findUnique.mockResolvedValue({ ...baseAdminRow, status: 'QUALIFIED' });
    prisma.chatLead.update.mockResolvedValue({ ...baseAdminRow, status: 'QUALIFIED', note: 'Mới' });

    await service.update('admin-1', 'lead-1', { note: 'Mới' });
    expect(prisma.chatLead.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { note: 'Mới' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        meta: { statusFrom: 'QUALIFIED', statusTo: 'QUALIFIED', hasNote: true, dealerId: null },
      }),
    );
  });
});
