import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { WaitlistService, parseWaitlistAdminQuery } from './waitlist.service';

function makePrisma() {
  const prisma: Record<string, any> = {
    vehicleModel: { findUnique: jest.fn() },
    vehicleTrim: { findUnique: jest.fn() },
    waitlistEntry: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return prisma;
}

function makeService() {
  const prisma = makePrisma();
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notify: jest.fn() };
  const service = new WaitlistService(prisma as never, audit as never, notifications as never);
  return { prisma, audit, notifications, service };
}

const adminRow = {
  id: 'w-1',
  email: 'customer@example.test',
  name: 'Nguyễn Văn An',
  modelId: 'model-1',
  trimId: 'trim-1',
  status: 'WAITING',
  notifiedAt: null,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  model: { name: 'VFe 5', slug: 'vfe-5' },
  trim: { name: 'Plus' },
};

describe('WaitlistService.join', () => {
  it('creates a WAITING guest entry for a published model with matching trim and audits it', async () => {
    const { prisma, audit, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ id: 'model-1', status: 'PUBLISHED' });
    prisma.vehicleTrim.findUnique.mockResolvedValue({ id: 'trim-1', modelId: 'model-1' });
    prisma.waitlistEntry.findFirst.mockResolvedValue(null);
    prisma.waitlistEntry.create.mockResolvedValue({ id: 'w-1', status: 'WAITING' });

    await expect(
      service.join({ email: '  Customer@Example.TEST ', name: '  Nguyễn Văn An  ', modelId: 'model-1', trimId: 'trim-1' }),
    ).resolves.toEqual({ id: 'w-1', status: 'WAITING', already: false });

    expect(prisma.waitlistEntry.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'customer@example.test', modelId: 'model-1', trimId: 'trim-1', status: { in: ['WAITING', 'NOTIFIED'] } },
      }),
    );
    expect(prisma.waitlistEntry.create).toHaveBeenCalledWith({
      data: {
        email: 'customer@example.test',
        name: 'Nguyễn Văn An',
        modelId: 'model-1',
        trimId: 'trim-1',
        status: 'WAITING',
        userId: null,
      },
      select: { id: true, status: true },
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: null,
        action: 'WAITLIST_JOINED',
        resource: 'WaitlistEntry',
        resourceId: 'w-1',
        meta: { modelId: 'model-1', trimId: 'trim-1', linkedAccount: false },
      }),
    );
  });

  it('links a signed-in caller only when the verified account email matches the submitted email', async () => {
    const { prisma, audit, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ id: 'model-1', status: 'PUBLISHED' });
    prisma.waitlistEntry.findFirst.mockResolvedValue(null);
    prisma.waitlistEntry.create.mockResolvedValue({ id: 'w-1', status: 'WAITING' });

    await expect(
      service.join({ email: 'Customer@Example.TEST', modelId: 'model-1' }, { sub: 'user-1', email: 'customer@example.test' }),
    ).resolves.toEqual({ id: 'w-1', status: 'WAITING', already: false });

    expect(prisma.waitlistEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', email: 'customer@example.test' }),
      select: { id: true, status: true },
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ actorId: 'user-1', meta: { modelId: 'model-1', trimId: null, linkedAccount: true } }),
    );

    // A signed-in user entering another person's email stays a guest entry.
    prisma.waitlistEntry.create.mockClear();
    prisma.waitlistEntry.create.mockResolvedValue({ id: 'w-2', status: 'WAITING' });
    await service.join({ email: 'other@example.test', modelId: 'model-1' }, { sub: 'user-1', email: 'customer@example.test' });
    expect(prisma.waitlistEntry.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: null, email: 'other@example.test' }),
      select: { id: true, status: true },
    });
  });

  it('collapses an existing active entry to a generic accepted response for guests and attaches it for its signed-in owner', async () => {
    const { prisma, audit, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ id: 'model-1', status: 'PUBLISHED' });
    prisma.waitlistEntry.findFirst.mockResolvedValue({
      id: 'w-existing',
      status: 'NOTIFIED',
      userId: null,
    });

    // Anonymous caller learns only that the request was accepted, never the id/status.
    await expect(service.join({ email: 'a@b.co', modelId: 'model-1' })).resolves.toEqual({
      status: 'WAITING',
      already: true,
    });
    expect(prisma.waitlistEntry.update).not.toHaveBeenCalled();

    // Matching signed-in account attaches and can own the row.
    await expect(
      service.join({ email: 'a@b.co', modelId: 'model-1' }, { sub: 'user-1', email: 'A@B.CO' }),
    ).resolves.toEqual({ id: 'w-existing', status: 'NOTIFIED', already: true });
    expect(prisma.waitlistEntry.update).toHaveBeenCalledWith({
      where: { id: 'w-existing' },
      data: { userId: 'user-1' },
    });

    // Another signed-in account still gets the masked response, never the id.
    prisma.waitlistEntry.findFirst.mockResolvedValue({ id: 'w-existing', status: 'NOTIFIED', userId: 'user-1' });
    await expect(
      service.join({ email: 'a@b.co', modelId: 'model-1' }, { sub: 'user-2', email: 'a@b.co' }),
    ).resolves.toEqual({ status: 'WAITING', already: true });

    expect(prisma.waitlistEntry.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('converges on the racing row when the partial unique index rejects a concurrent insert', async () => {
    const { prisma, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ id: 'model-1', status: 'PUBLISHED' });
    prisma.waitlistEntry.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'w-raced', status: 'WAITING', userId: null });
    prisma.waitlistEntry.create.mockRejectedValue({ code: 'P2002' });

    await expect(
      service.join({ email: 'Race@Example.TEST', modelId: 'model-1' }, { sub: 'user-1', email: 'race@example.test' }),
    ).resolves.toEqual({ id: 'w-raced', status: 'WAITING', already: true });
    expect(prisma.waitlistEntry.update).toHaveBeenCalledWith({
      where: { id: 'w-raced' },
      data: { userId: 'user-1' },
    });
  });

  it('rejects missing or unpublished models with a safe 404', async () => {
    const { prisma, service } = makeService();
    const missing: unknown = await service.join({ email: 'a@b.co', modelId: 'model-1' }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(missing).toBeInstanceOf(NotFoundException);
    expect(JSON.stringify((missing as NotFoundException).getResponse())).toContain('WAITLIST_MODEL_NOT_FOUND');

    prisma.vehicleModel.findUnique.mockResolvedValue({ id: 'model-1', status: 'DRAFT' });
    const draft: unknown = await service.join({ email: 'a@b.co', modelId: 'model-1' }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(draft).toBeInstanceOf(NotFoundException);
    expect(JSON.stringify((draft as NotFoundException).getResponse())).toContain('WAITLIST_MODEL_NOT_FOUND');
  });

  it('rejects a trim that does not belong to the model', async () => {
    const { prisma, service } = makeService();
    prisma.vehicleModel.findUnique.mockResolvedValue({ id: 'model-1', status: 'PUBLISHED' });
    prisma.vehicleTrim.findUnique.mockResolvedValue({ id: 'trim-x', modelId: 'other-model' });

    const error: unknown = await service.join({ email: 'a@b.co', modelId: 'model-1', trimId: 'trim-x' }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('WAITLIST_TRIM_INVALID');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects malformed email/name at service boundary too', async () => {
    const { service } = makeService();
    await expect(service.join({ email: 'bad', modelId: 'model-1' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.join({ email: 'a@b.co', name: '   ', modelId: 'model-1' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('WaitlistService.listMine / cancelMine', () => {
  it('lists owner entries strictly by userId, newest first, capped at 50, without email', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findMany.mockResolvedValue([
      {
        id: 'w-1',
        modelId: 'model-1',
        trimId: null,
        status: 'WAITING',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        notifiedAt: null,
        model: { name: 'VFe 5', slug: 'vfe-5' },
        trim: null,
      },
    ]);

    const result = await service.listMine({ sub: 'user-1', email: 'Owner@Example.TEST' });
    expect(prisma.waitlistEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
      }),
    );
    expect(result).toEqual([
      {
        id: 'w-1',
        modelId: 'model-1',
        modelName: 'VFe 5',
        modelSlug: 'vfe-5',
        trimId: null,
        trimName: null,
        status: 'WAITING',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        notifiedAt: null,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('@');
    expect(result[0]).not.toHaveProperty('email');
  });

  it('soft-cancels an owned entry and audits without hard delete', async () => {
    const { prisma, audit, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue({
      id: 'w-1',
      userId: 'user-1',
      email: 'owner@example.test',
      status: 'WAITING',
    });
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });

    await expect(service.cancelMine({ sub: 'user-1', email: 'owner@example.test' }, 'w-1')).resolves.toEqual({ count: 1 });
    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'w-1', status: { not: 'CANCELLED' } },
      data: { status: 'CANCELLED' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ action: 'WAITLIST_CANCELLED', resourceId: 'w-1', meta: { previousStatus: 'WAITING', source: 'customer' } }),
    );
  });

  it('never grants ownership from an unverified email match and returns 404 for guest, foreign or missing ids', async () => {
    const { prisma, service } = makeService();
    // Same email text but userId=null (guest or another account) is NOT owned.
    prisma.waitlistEntry.findUnique.mockResolvedValueOnce({
      id: 'w-guest',
      userId: null,
      email: 'guest@example.test',
      status: 'WAITING',
    });
    await expect(service.cancelMine({ sub: 'user-2', email: 'guest@example.test' }, 'w-guest')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.waitlistEntry.updateMany).not.toHaveBeenCalled();

    prisma.waitlistEntry.findUnique.mockResolvedValueOnce({
      id: 'w-foreign',
      userId: 'someone-else',
      email: 'other@example.test',
      status: 'WAITING',
    });
    const foreign: unknown = await service.cancelMine({ sub: 'user-2', email: 'guest@example.test' }, 'w-foreign').then(
      () => null,
      (error: unknown) => error,
    );
    expect(foreign).toBeInstanceOf(NotFoundException);

    prisma.waitlistEntry.findUnique.mockResolvedValueOnce(null);
    await expect(service.cancelMine({ sub: 'user-2', email: 'guest@example.test' }, 'missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns count 0 when already cancelled', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue({
      id: 'w-1',
      userId: 'user-1',
      email: 'owner@example.test',
      status: 'CANCELLED',
    });
    await expect(service.cancelMine({ sub: 'user-1' }, 'w-1')).resolves.toEqual({ count: 0 });
    expect(prisma.waitlistEntry.updateMany).not.toHaveBeenCalled();
  });
});

describe('WaitlistService.adminList', () => {
  const rowRecord = {
    id: 'w-1',
    email: 'customer@example.test',
    name: 'An',
    modelId: 'model-1',
    trimId: 'trim-1',
    status: 'WAITING',
    notifiedAt: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    model: { name: 'VFe 5', slug: 'vfe-5' },
    trim: { name: 'Plus' },
  };

  it('filters, paginates deterministically and returns exact global summary counts', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findMany.mockResolvedValue([rowRecord]);
    prisma.waitlistEntry.count.mockResolvedValue(12);
    prisma.waitlistEntry.groupBy.mockResolvedValue([
      { status: 'WAITING', _count: { _all: 5 } },
      { status: 'NOTIFIED', _count: { _all: 3 } },
      { status: 'FULFILLED', _count: { _all: 2 } },
      { status: 'CANCELLED', _count: { _all: 1 } },
    ]);

    const result = await service.adminList({ status: 'WAITING', modelId: 'model-1', page: '2', limit: '5' });
    expect(prisma.waitlistEntry.findMany).toHaveBeenCalledWith({
      where: { status: 'WAITING', modelId: 'model-1' },
      select: expect.any(Object),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 5,
      take: 5,
    });
    expect(prisma.waitlistEntry.groupBy).toHaveBeenCalledWith({ by: ['status'], _count: { _all: true } });
    expect(result).toEqual({
      data: [
        {
          id: 'w-1',
          email: 'customer@example.test',
          name: 'An',
          modelId: 'model-1',
          modelName: 'VFe 5',
          modelSlug: 'vfe-5',
          trimId: 'trim-1',
          trimName: 'Plus',
          status: 'WAITING',
          notifiedAt: null,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
        },
      ],
      meta: { page: 2, limit: 5, total: 12, pages: 3 },
      summary: { waiting: 5, notified: 3, fulfilled: 2, cancelled: 1 },
    });
  });

  it('defaults page=1 limit=25 and zero-fills missing summary keys', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findMany.mockResolvedValue([]);
    prisma.waitlistEntry.count.mockResolvedValue(0);
    prisma.waitlistEntry.groupBy.mockResolvedValue([]);
    const result = await service.adminList({});
    expect(result.meta).toEqual({ page: 1, limit: 25, total: 0, pages: 0 });
    expect(result.summary).toEqual({ waiting: 0, notified: 0, fulfilled: 0, cancelled: 0 });
  });

  it('rejects invalid status, modelId and pagination with machine-prefixed 400', () => {
    expect(() => parseWaitlistAdminQuery({ status: 'PENDING' })).toThrow('WAITLIST_STATUS_FILTER_INVALID');
    expect(() => parseWaitlistAdminQuery({ status: 'waiting' })).toThrow('WAITLIST_STATUS_FILTER_INVALID');
    expect(() => parseWaitlistAdminQuery({ modelId: 'bad id' })).toThrow('WAITLIST_MODEL_FILTER_INVALID');
    expect(() => parseWaitlistAdminQuery({ page: '0' })).toThrow('WAITLIST_PAGINATION_INVALID');
    expect(() => parseWaitlistAdminQuery({ page: '1000001' })).toThrow('WAITLIST_PAGINATION_INVALID');
    expect(() => parseWaitlistAdminQuery({ limit: '101' })).toThrow('WAITLIST_PAGINATION_INVALID');
    expect(() => parseWaitlistAdminQuery({ limit: 'abc' })).toThrow('WAITLIST_PAGINATION_INVALID');
    expect(() => parseWaitlistAdminQuery({ page: ['1', '2'] as unknown as string })).toThrow('WAITLIST_PAGINATION_INVALID');
  });
});

describe('WaitlistService.notify', () => {
  const notifyRecord = {
    id: 'w-1',
    status: 'WAITING',
    userId: 'user-1',
    modelId: 'model-1',
    trimId: 'trim-1',
    model: { name: 'VFe 5', slug: 'vfe-5' },
    trim: { name: 'Plus' },
  };

  it('returns 404 for a missing entry', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue(null);
    await expect(service.notify('admin-1', 'missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('is idempotent for an already NOTIFIED entry without writing again', async () => {
    const { prisma, notifications, audit, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue({ ...notifyRecord, status: 'NOTIFIED' });
    await expect(service.notify('admin-1', 'w-1')).resolves.toEqual({
      id: 'w-1',
      status: 'NOTIFIED',
      already: true,
      notificationId: null,
    });
    expect(prisma.waitlistEntry.updateMany).not.toHaveBeenCalled();
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns an honest 409 WAITLIST_GUEST_NO_INBOX for guest entries without userId', async () => {
    const { prisma, notifications, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue({ ...notifyRecord, userId: null });
    const error: unknown = await service.notify('admin-1', 'w-1').then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect(JSON.stringify((error as ConflictException).getResponse())).toContain('WAITLIST_GUEST_NO_INBOX');
    expect(notifications.notify).not.toHaveBeenCalled();
    expect(prisma.waitlistEntry.updateMany).not.toHaveBeenCalled();
  });

  it('rejects non-WAITING states other than NOTIFIED', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue({ ...notifyRecord, status: 'FULFILLED' });
    const error: unknown = await service.notify('admin-1', 'w-1').then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('WAITLIST_INVALID_STATE');
  });

  it('marks NOTIFIED, writes one inbox notification and audits inside the transaction', async () => {
    const { prisma, notifications, audit, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue(notifyRecord);
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });
    notifications.notify.mockResolvedValue({ id: 'notif-1' });

    const result = await service.notify('admin-1', 'w-1');
    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'w-1', status: 'WAITING' },
      data: { status: 'NOTIFIED', notifiedAt: expect.any(Date) },
    });
    expect(notifications.notify).toHaveBeenCalledWith(
      'user-1',
      'WAITLIST_AVAILABLE',
      'Mẫu xe VFe 5 có cập nhật mới',
      expect.stringContaining('/vehicles/vfe-5'),
      '/vehicles/vfe-5',
      prisma,
    );
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'WAITLIST_NOTIFIED',
        resource: 'WaitlistEntry',
        resourceId: 'w-1',
        meta: { modelId: 'model-1', trimId: 'trim-1', notificationId: 'notif-1' },
      }),
    );
    expect(result).toEqual({ id: 'w-1', status: 'NOTIFIED', notifiedAt: expect.any(Date), notificationId: 'notif-1' });
  });
});

describe('WaitlistService.updateStatus', () => {
  it('rejects NOTIFIED and unknown statuses at the service boundary', async () => {
    const { service } = makeService();
    for (const status of ['NOTIFIED', 'PENDING', undefined]) {
      const error: unknown = await service.updateStatus('admin-1', 'w-1', status).then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(BadRequestException);
      expect(JSON.stringify((error as BadRequestException).getResponse())).toContain('WAITLIST_STATUS_INVALID');
    }
  });

  it('returns 404 for a missing entry', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue(null);
    await expect(service.updateStatus('admin-1', 'missing', 'FULFILLED')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('updates conditionally, audits WAITLIST_STATUS_CHANGED with from/to and returns the admin row', async () => {
    const { prisma, audit, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue(adminRow);
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });
    prisma.waitlistEntry.findUniqueOrThrow.mockResolvedValue({ ...adminRow, status: 'FULFILLED' });

    const result = await service.updateStatus('admin-1', 'w-1', 'FULFILLED');
    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'w-1', status: 'WAITING' },
      data: { status: 'FULFILLED' },
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'WAITLIST_STATUS_CHANGED',
        resource: 'WaitlistEntry',
        resourceId: 'w-1',
        meta: { from: 'WAITING', to: 'FULFILLED' },
      }),
    );
    expect(result).toEqual({
      id: 'w-1',
      email: 'customer@example.test',
      name: 'Nguyễn Văn An',
      modelId: 'model-1',
      modelName: 'VFe 5',
      modelSlug: 'vfe-5',
      trimId: 'trim-1',
      trimName: 'Plus',
      status: 'FULFILLED',
      notifiedAt: null,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
    });
  });

  it('clears notifiedAt when reopening to WAITING and skips writes when status is unchanged', async () => {
    const { prisma, audit, service } = makeService();
    const notified = { ...adminRow, status: 'NOTIFIED', notifiedAt: new Date('2026-12-02T00:00:00.000Z') };
    prisma.waitlistEntry.findUnique.mockResolvedValue(notified);
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });
    prisma.waitlistEntry.findUniqueOrThrow.mockResolvedValue({ ...adminRow, status: 'WAITING', notifiedAt: null });
    await service.updateStatus('admin-1', 'w-1', 'WAITING');
    expect(prisma.waitlistEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'w-1', status: 'NOTIFIED' },
      data: { status: 'WAITING', notifiedAt: null },
    });

    prisma.waitlistEntry.updateMany.mockClear();
    audit.record.mockClear();
    prisma.waitlistEntry.findUnique.mockResolvedValue(adminRow);
    await expect(service.updateStatus('admin-1', 'w-1', 'WAITING')).resolves.toEqual(expect.objectContaining({ status: 'WAITING' }));
    expect(prisma.waitlistEntry.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns a conflict when a concurrent update wins the conditional claim', async () => {
    const { prisma, service } = makeService();
    prisma.waitlistEntry.findUnique.mockResolvedValue(adminRow);
    prisma.waitlistEntry.updateMany.mockResolvedValue({ count: 0 });
    const error: unknown = await service.updateStatus('admin-1', 'w-1', 'CANCELLED').then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect(JSON.stringify((error as ConflictException).getResponse())).toContain('WAITLIST_STATUS_CONFLICT');
  });
});
