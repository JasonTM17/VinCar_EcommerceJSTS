import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import type { CreateReviewDto, UpdateReviewDto } from './dto';
import {
  REVIEW_ADMIN_EXCERPT_LENGTH,
  REVIEW_BODY_MAX_LENGTH,
  REVIEW_ELIGIBLE_ORDER_STATUSES,
  REVIEW_ERRORS,
  REVIEW_OWNED_MAX_ITEMS,
  REVIEW_REPLY_MAX_LENGTH,
  REVIEW_REPLY_MIN_LENGTH,
  REVIEW_SUMMARY_MAX_MODELS,
  REVIEW_TITLE_MAX_LENGTH,
} from './reviews.constants';
import { PSYCHOLOGY_INVALIDATION_CHANNEL, PSYCHOLOGY_REPORT_CACHE_TTL_MS, ReviewsService } from './reviews.service';

const CUSTOMER = { sub: 'customer-1', email: 'customer@example.vn', role: 'CUSTOMER' };
const OTHER_CUSTOMER = 'customer-2';
const ADMIN = { sub: 'admin-1', email: 'admin@example.vn', role: 'ADMIN' };
const MODEL_ID = 'model-1';
const REVIEW_ID = 'review-1';
const NOW = new Date('2026-12-05T16:00:00.000Z');

const createInput = {
  rating: 5,
  title: 'Xe rất êm',
  body: 'Sau hai tháng sử dụng, xe vận hành ổn định và chi phí sạc thấp.',
} as CreateReviewDto;

function makeService(redis?: unknown) {
  const tx = {
    vehicleModel: { findUnique: jest.fn() },
    vehicleReview: {
      findUnique: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      deleteMany: jest.fn(),
    },
    $queryRaw: jest.fn(),
  };
  const prisma = {
    vehicleModel: { findUnique: jest.fn() },
    vehicleReview: {
      findMany: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    $transaction: jest.fn((callback: (txArg: typeof tx) => unknown) => callback(tx)),
  } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const notifications = { notify: jest.fn().mockResolvedValue({}) };
  const service = new ReviewsService(prisma, audit as never, notifications as never, redis as never);
  return { service, prisma, tx, audit, notifications };
}

function makeRedis() {
  const handlers = new Map<string, (message: string) => void>();
  const unsubscribe = jest.fn();
  const redis = {
    publish: jest.fn().mockResolvedValue(true),
    subscribe: jest.fn((channel: string, handler: (message: string) => void) => {
      handlers.set(channel, handler);
      return unsubscribe;
    }),
  };
  return { redis, handlers, unsubscribe };
}

async function captureError(promise: Promise<unknown>) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
}

function reviewRow(overrides: Record<string, unknown> = {}) {
  return {
    id: REVIEW_ID,
    userId: CUSTOMER.sub,
    vehicleModelId: MODEL_ID,
    rating: 5,
    title: 'Xe rất êm',
    body: 'Sau hai tháng sử dụng, xe vận hành ổn định và chi phí sạc thấp.',
    status: 'PUBLISHED',
    createdAt: NOW,
    updatedAt: NOW,
    user: { name: 'Nguyễn Văn An', email: 'secret@example.vn' },
    ...overrides,
  };
}

function arrangeCreateEligible(tx: ReturnType<typeof makeService>['tx']) {
  tx.vehicleModel.findUnique.mockResolvedValue({ id: MODEL_ID });
  tx.vehicleReview.findUnique.mockResolvedValue(null);
  tx.$queryRaw.mockResolvedValue([{ orderId: 'order-1' }]);
  tx.vehicleReview.create.mockImplementation(async (args: { data: Record<string, unknown> }) => reviewRow({ id: 'review-new', ...args.data }));
}

const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: '6.19.0' });

describe('ReviewsService verified-purchase creation', () => {
  it('creates a PUBLISHED review for a deposit-backed order and returns only a masked reviewer identity', async () => {
    const { service, tx, audit } = makeService();
    arrangeCreateEligible(tx);

    const created = await service.create(CUSTOMER.sub, MODEL_ID, {
      ...createInput,
      title: '  Xe rất êm  ',
      body: '  Sau hai tháng sử dụng, xe vận hành ổn định và chi phí sạc thấp.  ',
    } as CreateReviewDto);

    expect(tx.vehicleModel.findUnique).toHaveBeenCalledWith({ where: { id: MODEL_ID }, select: { id: true } });
    expect(tx.vehicleReview.findUnique).toHaveBeenCalledWith({
      where: { userId_vehicleModelId: { userId: CUSTOMER.sub, vehicleModelId: MODEL_ID } },
      select: { id: true },
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.vehicleReview.create).toHaveBeenCalledTimes(1);
    const createArgs = tx.vehicleReview.create.mock.calls[0][0];
    expect(createArgs.data).toEqual({
      userId: CUSTOMER.sub,
      vehicleModelId: MODEL_ID,
      rating: 5,
      title: 'Xe rất êm',
      body: 'Sau hai tháng sử dụng, xe vận hành ổn định và chi phí sạc thấp.',
      status: 'PUBLISHED',
    });
    expect(createArgs.select.user).toEqual({ select: { name: true } });
    expect(createArgs.select).not.toHaveProperty('userId');
    expect(created).toEqual(
      expect.objectContaining({
        id: 'review-new',
        rating: 5,
        title: 'Xe rất êm',
        status: 'PUBLISHED',
        reviewerDisplayName: 'Nguyễn V. A***',
      }),
    );
    expect(created).not.toHaveProperty('userId');
    expect(created).not.toHaveProperty('user');
    expect(JSON.stringify(created)).not.toContain(CUSTOMER.sub);
    expect(JSON.stringify(created)).not.toContain(CUSTOMER.email);
    expect(JSON.stringify(created)).not.toContain('secret@example.vn');
    expect(JSON.stringify(created)).not.toContain('Văn');
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: CUSTOMER.sub,
        action: 'REVIEW_CREATED',
        resource: 'VehicleReview',
        resourceId: 'review-new',
        meta: { vehicleModelId: MODEL_ID, rating: 5 },
      }),
    );
  });

  it('uses the exact Order -> Quote.config.trimId -> VehicleTrim.modelId purchase linkage and only deposit-backed states', async () => {
    const { service, tx } = makeService();
    arrangeCreateEligible(tx);

    await service.create(CUSTOMER.sub, MODEL_ID, createInput);

    const call = tx.$queryRaw.mock.calls[0];
    const sqlText = (call[0] as TemplateStringsArray).join(' ');
    expect(sqlText).toContain('FROM "Order" o');
    expect(sqlText).toContain('JOIN "Quote" q ON q."id" = o."quoteId"');
    expect(sqlText).toContain('JOIN "VehicleTrim" vt ON vt."id" = (q."config" ->> \'trimId\')');
    expect(sqlText).toContain('vt."modelId"');
    expect(sqlText).not.toContain('OrderItem');
    expect(call[1]).toBe(CUSTOMER.sub);
    const nestedStatuses = call[2] as { values?: unknown[] };
    expect(nestedStatuses.values).toEqual([...REVIEW_ELIGIBLE_ORDER_STATUSES]);
    expect(nestedStatuses.values).toEqual(['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED']);
    expect(nestedStatuses.values).not.toContain('PENDING_DEPOSIT');
    expect(nestedStatuses.values).not.toContain('CANCELLED');
    expect(call[3]).toBe(MODEL_ID);
  });

  function arrangeOrderStatusMatrix(tx: ReturnType<typeof makeService>['tx'], orderStatus: string) {
    tx.vehicleModel.findUnique.mockResolvedValue({ id: MODEL_ID });
    tx.vehicleReview.findUnique.mockResolvedValue(null);
    tx.$queryRaw.mockImplementation(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      // The nested Prisma.join object carries exactly what the SQL IN (...) list
      // will contain. This miniature executor therefore keys the matrix off the
      // implementation's own parameters rather than a copied test constant.
      const nestedStatuses = values[1] as { values?: string[] };
      return nestedStatuses.values?.includes(orderStatus) ? [{ orderId: 'order-1' }] : [];
    });
    tx.vehicleReview.create.mockImplementation(async (args: { data: Record<string, unknown> }) => reviewRow({ id: `review-${orderStatus}`, ...args.data }));
  }

  it.each(['DEPOSIT_PAID', 'ALLOCATED', 'DELIVERED'])('permits review creation when the buyer order is %s', async (orderStatus) => {
    const { service, tx } = makeService();
    arrangeOrderStatusMatrix(tx, orderStatus);

    await service.create(CUSTOMER.sub, MODEL_ID, createInput);

    expect(tx.vehicleReview.create).toHaveBeenCalledTimes(1);
  });

  it.each(['PENDING_DEPOSIT', 'CANCELLED'])('rejects review creation when the buyer order is %s', async (orderStatus) => {
    const { service, tx, audit } = makeService();
    arrangeOrderStatusMatrix(tx, orderStatus);

    const error = await captureError(service.create(CUSTOMER.sub, MODEL_ID, createInput));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.notEligible);
    expect((error as Error).message).toContain('REVIEW_NOT_ELIGIBLE');
    expect(tx.vehicleReview.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects a duplicate review with REVIEW_ALREADY_EXISTS before spending the purchase-eligibility query', async () => {
    const { service, tx, audit } = makeService();
    tx.vehicleModel.findUnique.mockResolvedValue({ id: MODEL_ID });
    tx.vehicleReview.findUnique.mockResolvedValue({ id: 'existing-review' });

    const error = await captureError(service.create(CUSTOMER.sub, MODEL_ID, createInput));

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.alreadyExists);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.vehicleReview.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('translates a concurrent first-review unique race into REVIEW_ALREADY_EXISTS', async () => {
    const { service, tx } = makeService();
    arrangeCreateEligible(tx);
    tx.vehicleReview.create.mockRejectedValue(p2002);

    const error = await captureError(service.create(CUSTOMER.sub, MODEL_ID, createInput));

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.alreadyExists);
  });

  it('returns the machine-prefixed Vietnamese 404 when the vehicle model does not exist', async () => {
    const { service, tx } = makeService();
    tx.vehicleModel.findUnique.mockResolvedValue(null);

    const error = await captureError(service.create(CUSTOMER.sub, 'missing-model', createInput));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.vehicleNotFound);
    expect(tx.vehicleReview.findUnique).not.toHaveBeenCalled();
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...createInput, rating: 0 }, REVIEW_ERRORS.ratingInvalid],
    [{ ...createInput, rating: 6 }, REVIEW_ERRORS.ratingInvalid],
    [{ ...createInput, rating: 4.5 }, REVIEW_ERRORS.ratingInvalid],
    [{ ...createInput, body: '   ' }, REVIEW_ERRORS.bodyInvalid],
    [{ ...createInput, body: 'x'.repeat(REVIEW_BODY_MAX_LENGTH + 1) }, REVIEW_ERRORS.bodyInvalid],
    [{ ...createInput, title: 'x'.repeat(REVIEW_TITLE_MAX_LENGTH + 1) }, REVIEW_ERRORS.titleInvalid],
  ])('fails closed on invalid service input %# before opening a transaction', async (input, message) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.create(CUSTOMER.sub, MODEL_ID, input as CreateReviewDto));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(message);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('ReviewsService public listing, masking and aggregation', () => {
  function arrangePublic(rows: unknown[], groups: Array<{ rating: number; _count: { _all: number } }>, total = rows.length) {
    const { service, prisma } = makeService();
    (prisma.vehicleModel.findUnique as unknown as jest.Mock).mockResolvedValue({ id: MODEL_ID, status: 'PUBLISHED' });
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockImplementation(async (args: { where: { status: string }; skip?: number; take?: number }) => {
      const visible = rows.filter((row) => (row as { status: string }).status === args.where.status);
      return visible.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? visible.length));
    });
    (prisma.vehicleReview.count as unknown as jest.Mock).mockResolvedValue(total);
    (prisma.vehicleReview.groupBy as unknown as jest.Mock).mockResolvedValue(groups);
    return { service, prisma };
  }

  it('returns paginated PUBLISHED reviews with exact all-page aggregate math and masked names', async () => {
    const rows = [
      reviewRow({ id: 'review-5a', rating: 5, user: { name: 'Nguyễn Văn An', email: 'a@example.vn' } }),
      reviewRow({ id: 'review-hidden', rating: 1, status: 'HIDDEN', user: { name: 'Hidden Person', email: 'hidden@example.vn' } }),
      reviewRow({ id: 'review-4', rating: 4, user: { name: 'Trần Thị Bích Ngọc', email: 'b@example.vn' } }),
    ];
    const groups = [
      { rating: 5, _count: { _all: 2 } },
      { rating: 4, _count: { _all: 1 } },
      { rating: 1, _count: { _all: 1 } },
    ];
    const { service, prisma } = arrangePublic(rows, groups, 4);

    const result = await service.listPublic(MODEL_ID, 1, 2);

    const expectedWhere = { vehicleModelId: MODEL_ID, status: 'PUBLISHED' };
    expect(prisma.vehicleReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expectedWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 0,
        take: 2,
      }),
    );
    expect(prisma.vehicleReview.count).toHaveBeenCalledWith({ where: expectedWhere });
    expect(prisma.vehicleReview.groupBy).toHaveBeenCalledWith({ by: ['rating'], where: expectedWhere, _count: { _all: true } });
    expect(result.meta).toEqual({ page: 1, limit: 2, total: 4, pages: 2 });
    expect(result.data.map((review: { id: string }) => review.id)).toEqual(['review-5a', 'review-4']);
    expect(result.data.map((review: { id: string }) => review.id)).not.toContain('review-hidden');
    expect(result.data[0].reviewerDisplayName).toBe('Nguyễn V. A***');
    expect(result.data[1].reviewerDisplayName).toBe('Trần T. B. N***');
    expect(result.aggregate).toEqual({
      averageRating: 3.75,
      count: 4,
      distribution: { 1: 1, 2: 0, 3: 0, 4: 1, 5: 2 },
    });
    expect(Object.values(result.aggregate.distribution).reduce((sum, count) => sum + count, 0)).toBe(result.aggregate.count);

    const serialized = JSON.stringify(result);
    for (const leaked of ['userId', 'customer-1', 'a@example.vn', 'b@example.vn', 'hidden@example.vn', 'Hidden Person']) {
      expect(serialized).not.toContain(leaked);
    }
    expect(serialized).not.toContain('Văn An');
    expect(serialized).not.toContain('Bích Ngọc');
  });

  it('serializes the official admin reply and timestamp on published reviews while keeping reviewer PII hidden', async () => {
    const repliedAt = new Date('2026-12-10T09:30:00.000Z');
    const rows = [
      reviewRow({
        id: 'review-replied',
        adminReply: 'Cảm ơn anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.',
        adminRepliedAt: repliedAt,
      }),
      reviewRow({ id: 'review-no-reply', adminReply: null, adminRepliedAt: null }),
    ];
    const { service, prisma } = arrangePublic(rows, [{ rating: 5, _count: { _all: 2 } }], 2);
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue(rows);

    const result = await service.listPublic(MODEL_ID);

    expect(result.data[0]).toEqual(
      expect.objectContaining({
        id: 'review-replied',
        adminReply: 'Cảm ơn anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.',
        adminRepliedAt: repliedAt,
      }),
    );
    expect(result.data[1]).toEqual(
      expect.objectContaining({ id: 'review-no-reply', adminReply: null, adminRepliedAt: null }),
    );
    const serialized = JSON.stringify(result);
    for (const leaked of ['userId', CUSTOMER.sub, 'secret@example.vn', 'Văn']) {
      expect(serialized).not.toContain(leaked);
    }
  });

  it('hides adminRepliedAt when a legacy row has a reply but no timestamp', async () => {
    const rows = [reviewRow({ id: 'review-legacy', adminReply: 'Cảm ơn anh.', adminRepliedAt: null })];
    const { service, prisma } = arrangePublic(rows, [{ rating: 5, _count: { _all: 1 } }], 1);
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue(rows);

    const result = await service.listPublic(MODEL_ID);

    expect(result.data[0]).toEqual(expect.objectContaining({ adminReply: 'Cảm ơn anh.', adminRepliedAt: null }));
  });

  it('uses the requested page window and returns zeroed aggregate math when there are no reviews', async () => {
    const { service, prisma } = arrangePublic([], [], 0);

    const result = await service.listPublic(MODEL_ID, 3, 20);

    expect(prisma.vehicleReview.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 40, take: 20 }));
    expect(result).toEqual({
      data: [],
      aggregate: { averageRating: 0, count: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
      meta: { page: 3, limit: 20, total: 0, pages: 0 },
    });
  });

  it.each([null, { id: MODEL_ID, status: 'DRAFT' }, { id: MODEL_ID, status: 'ARCHIVED' }])(
    'does not expose reviews through the public endpoint for missing/unpublished model %s',
    async (model) => {
      const { service, prisma } = makeService();
      (prisma.vehicleModel.findUnique as unknown as jest.Mock).mockResolvedValue(model);

      const error = await captureError(service.listPublic(MODEL_ID));

      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as Error).message).toBe(REVIEW_ERRORS.vehicleNotFound);
      expect(prisma.vehicleReview.findMany).not.toHaveBeenCalled();
      expect(prisma.vehicleReview.groupBy).not.toHaveBeenCalled();
    },
  );

  it.each([
    [0, 10],
    [-1, 10],
    [1.5, 10],
    [Number.NaN, 10],
    [1, 0],
    [1, 51],
    [1, 1.5],
  ])('rejects invalid pagination page=%s limit=%s', async (page, limit) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.listPublic(MODEL_ID, page, limit));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.paginationInvalid);
    expect(prisma.vehicleModel.findUnique).not.toHaveBeenCalled();
  });
});

describe('ReviewsService public batch model summaries', () => {
  function arrangeSummary(
    groups: Array<{ vehicleModelId: string; rating: number; _count: { _all: number } }>,
  ) {
    const { service, prisma } = makeService();
    (prisma.vehicleReview.groupBy as unknown as jest.Mock).mockResolvedValue(groups);
    return { service, prisma };
  }

  it('uses one bounded grouped query filtered to published models and published reviews only', async () => {
    const { service, prisma } = arrangeSummary([
      { vehicleModelId: 'model-1', rating: 5, _count: { _all: 2 } },
      { vehicleModelId: 'model-1', rating: 4, _count: { _all: 1 } },
      // model-2 has no groups (hidden/unpublished/zero) and must be omitted.
    ]);

    const result = await service.modelSummaries(['model-1', 'model-2']);

    expect(prisma.vehicleReview.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.vehicleReview.groupBy).toHaveBeenCalledWith({
      by: ['vehicleModelId', 'rating'],
      where: {
        status: 'PUBLISHED',
        vehicleModelId: { in: ['model-1', 'model-2'] },
        vehicleModel: { status: 'PUBLISHED' },
      },
      _count: { _all: true },
    });
    expect(prisma.vehicleReview.findMany).not.toHaveBeenCalled();
    expect(prisma.vehicleReview.count).not.toHaveBeenCalled();
    expect(result).toEqual({
      data: [
        {
          modelId: 'model-1',
          averageRating: 14 / 3,
          count: 3,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 },
        },
      ],
    });
    expect(result.data.map((row: { modelId: string }) => row.modelId)).toEqual(['model-1']);
  });

  it('returns an empty list when requested models have no published reviews', async () => {
    const { service, prisma } = arrangeSummary([]);

    const result = await service.modelSummaries(['missing-model', 'draft-model']);

    expect(result).toEqual({ data: [] });
    expect(prisma.vehicleReview.groupBy).toHaveBeenCalledTimes(1);
  });

  it('trims and dedupes ids before the single grouped query', async () => {
    const { service, prisma } = arrangeSummary([
      { vehicleModelId: 'model-1', rating: 3, _count: { _all: 1 } },
      { vehicleModelId: 'model-2', rating: 5, _count: { _all: 1 } },
    ]);

    const result = await service.modelSummaries([' model-1 ', 'model-1', 'model-2']);

    expect(prisma.vehicleReview.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ vehicleModelId: { in: ['model-1', 'model-2'] } }),
      }),
    );
    expect(result.data.map((row: { modelId: string }) => row.modelId)).toEqual(['model-1', 'model-2']);
  });

  it.each([
    ['empty', []],
    ['invalid id', ['model 1']],
    ['path-like id', ['../secret']],
    ['non-string', [42]],
  ])('fails closed on %s input before querying', async (_label, ids) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.modelSummaries(ids as string[]));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.modelIdsInvalid);
    expect(prisma.vehicleReview.groupBy).not.toHaveBeenCalled();
  });

  it('rejects more than the 20-model cap before querying', async () => {
    const { service, prisma } = makeService();
    const ids = Array.from({ length: REVIEW_SUMMARY_MAX_MODELS + 1 }, (_, index) => `model-${index}`);

    const error = await captureError(service.modelSummaries(ids));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.modelIdsInvalid);
    expect(prisma.vehicleReview.groupBy).not.toHaveBeenCalled();
  });
});

describe('ReviewsService owner review listing', () => {
  function ownedRow(overrides: Record<string, unknown> = {}) {
    return reviewRow({
      vehicleModel: { id: MODEL_ID, name: 'LV-Sport GT', slug: 'lv-sport-gt' },
      ...overrides,
    });
  }

  function arrangeOwnedList(rows: Array<ReturnType<typeof ownedRow>>) {
    const { service, prisma } = makeService();
    const findMany = prisma.vehicleReview.findMany as unknown as jest.Mock;
    findMany.mockImplementation(async (args: { where: { userId: string }; take: number }) =>
      rows.filter((row) => row.userId === args.where.userId).slice(0, args.take),
    );
    return { service, findMany };
  }

  it('scopes the query to the caller and never serializes another customer review', async () => {
    const { service, findMany } = arrangeOwnedList([
      ownedRow({ id: 'own-review', userId: CUSTOMER.sub }),
      ownedRow({
        id: 'foreign-review',
        userId: OTHER_CUSTOMER,
        body: 'nội dung riêng tư của khách hàng khác',
        user: { name: 'Khách Hàng Khác', email: 'victim@example.vn' },
      }),
    ]);

    const result = await service.listOwn(CUSTOMER.sub);

    const query = findMany.mock.calls[0][0] as { where: Record<string, unknown> };
    expect(query.where).toEqual({ userId: CUSTOMER.sub });
    expect(query.where).not.toHaveProperty('status');
    expect(result.map((review: { id: string }) => review.id)).toEqual(['own-review']);
    const serialized = JSON.stringify(result);
    for (const leaked of ['foreign-review', OTHER_CUSTOMER, 'victim@example.vn', 'Khách Hàng Khác', 'nội dung riêng tư']) {
      expect(serialized).not.toContain(leaked);
    }
    expect(serialized).not.toContain(CUSTOMER.sub);
    expect(serialized).not.toContain('userId');
  });

  it('includes HIDDEN reviews with their honest status plus vehicle model id/name/slug for linking', async () => {
    const { service } = arrangeOwnedList([
      ownedRow({
        id: 'own-hidden-review',
        status: 'HIDDEN',
        vehicleModelId: 'model-hidden',
        vehicleModel: { id: 'model-hidden', name: 'LV-City Mini', slug: 'lv-city-mini' },
      }),
    ]);

    const result = await service.listOwn(CUSTOMER.sub);

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(
      expect.objectContaining({
        id: 'own-hidden-review',
        status: 'HIDDEN',
        vehicleModelId: 'model-hidden',
        vehicleModel: { id: 'model-hidden', name: 'LV-City Mini', slug: 'lv-city-mini' },
        reviewerDisplayName: 'Nguyễn V. A***',
      }),
    );
    expect(result[0]).not.toHaveProperty('userId');
    expect(result[0]).not.toHaveProperty('user');
  });

  it('returns an empty list and uses the documented newest-first 100-row cap', async () => {
    const { service, findMany } = arrangeOwnedList([]);

    await expect(service.listOwn(CUSTOMER.sub)).resolves.toEqual([]);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: CUSTOMER.sub },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: REVIEW_OWNED_MAX_ITEMS,
      }),
    );
    expect(REVIEW_OWNED_MAX_ITEMS).toBe(100);
  });
});

describe('ReviewsService owner edit and delete isolation', () => {
  function arrangeOwned(tx: ReturnType<typeof makeService>['tx'], overrides: Record<string, unknown> = {}) {
    tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, userId: CUSTOMER.sub, status: 'PUBLISHED', vehicleModelId: MODEL_ID, ...overrides });
  }

  it('edits rating/title/body atomically for the owner without changing moderation status', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx, { status: 'HIDDEN' });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
    tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(reviewRow({ status: 'HIDDEN', rating: 4, title: 'Cập nhật', body: 'Nội dung mới' }));

    const updated = await service.updateOwn(CUSTOMER.sub, REVIEW_ID, {
      rating: 4,
      title: '  Cập nhật  ',
      body: '  Nội dung mới  ',
    } as UpdateReviewDto);

    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({
      where: { id: REVIEW_ID, userId: CUSTOMER.sub },
      data: { rating: 4, title: 'Cập nhật', body: 'Nội dung mới' },
    });
    const data = tx.vehicleReview.updateMany.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty('status');
    expect(updated).toEqual(expect.objectContaining({ status: 'HIDDEN', rating: 4, reviewerDisplayName: 'Nguyễn V. A***' }));
    expect(updated).not.toHaveProperty('userId');
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: CUSTOMER.sub,
        action: 'REVIEW_UPDATED',
        resource: 'VehicleReview',
        resourceId: REVIEW_ID,
        meta: expect.objectContaining({ vehicleModelId: MODEL_ID, status: 'HIDDEN', fields: ['rating', 'title', 'body'] }),
      }),
    );
  });

  it('preserves an existing admin reply when the owner edits rating/title/body', async () => {
    const { service, tx } = makeService();
    const repliedAt = new Date('2026-12-10T09:30:00.000Z');
    arrangeOwned(tx);
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
    tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(
      reviewRow({
        rating: 4,
        title: 'Cập nhật',
        body: 'Nội dung mới',
        adminReply: 'Cảm ơn anh đã phản hồi.',
        adminRepliedAt: repliedAt,
      }),
    );

    const updated = await service.updateOwn(CUSTOMER.sub, REVIEW_ID, {
      rating: 4,
      title: 'Cập nhật',
      body: 'Nội dung mới',
    } as UpdateReviewDto);

    const data = tx.vehicleReview.updateMany.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty('adminReply');
    expect(data).not.toHaveProperty('adminRepliedAt');
    expect(updated).toEqual(
      expect.objectContaining({
        adminReply: 'Cảm ơn anh đã phản hồi.',
        adminRepliedAt: repliedAt,
      }),
    );
  });

  it('does not expose or mutate another customer review on edit', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx, { userId: OTHER_CUSTOMER });

    const error = await captureError(service.updateOwn(CUSTOMER.sub, REVIEW_ID, { rating: 4 } as UpdateReviewDto));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns REVIEW_NOT_FOUND for a missing edit target and REVIEW_NOTHING_TO_UPDATE for an empty patch', async () => {
    const { service, tx, prisma } = makeService();
    tx.vehicleReview.findUnique.mockResolvedValue(null);

    const missing = await captureError(service.updateOwn(CUSTOMER.sub, 'missing', { rating: 4 } as UpdateReviewDto));
    expect(missing).toBeInstanceOf(NotFoundException);
    expect((missing as Error).message).toBe(REVIEW_ERRORS.notFound);

    const empty = await captureError(service.updateOwn(CUSTOMER.sub, REVIEW_ID, {} as UpdateReviewDto));
    expect(empty).toBeInstanceOf(BadRequestException);
    expect((empty as Error).message).toBe(REVIEW_ERRORS.nothingToUpdate);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1); // only the missing-target call opened a transaction
  });

  it('hard-deletes only the owner row and audits the deletion inside the same transaction', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx);
    tx.vehicleReview.deleteMany.mockResolvedValue({ count: 1 });

    const result = await service.deleteOwn(CUSTOMER.sub, REVIEW_ID);

    expect(tx.vehicleReview.deleteMany).toHaveBeenCalledWith({ where: { id: REVIEW_ID, userId: CUSTOMER.sub } });
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
    expect(result).toEqual({ id: REVIEW_ID, deleted: true });
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: CUSTOMER.sub,
        action: 'REVIEW_DELETED',
        resource: 'VehicleReview',
        resourceId: REVIEW_ID,
        meta: { vehicleModelId: MODEL_ID, status: 'PUBLISHED' },
      }),
    );
  });

  it('does not expose or mutate another customer review on delete', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx, { userId: OTHER_CUSTOMER });

    const error = await captureError(service.deleteOwn(CUSTOMER.sub, REVIEW_ID));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(tx.vehicleReview.deleteMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('fails closed when a concurrent delete wins the owner delete race', async () => {
    const { service, tx, audit } = makeService();
    arrangeOwned(tx);
    tx.vehicleReview.deleteMany.mockResolvedValue({ count: 0 });

    const error = await captureError(service.deleteOwn(CUSTOMER.sub, REVIEW_ID));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.notFound);
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('ReviewsService admin moderation', () => {
  function arrangeModeration(tx: ReturnType<typeof makeService>['tx'], status: string, claimCount = 1) {
    tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, status, vehicleModelId: MODEL_ID, userId: CUSTOMER.sub });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: claimCount });
    tx.vehicleReview.findUniqueOrThrow.mockImplementation(async () => reviewRow({ status: status === 'PUBLISHED' ? 'HIDDEN' : 'PUBLISHED' }));
  }

  it('hides a PUBLISHED review through one conditional transition and writes REVIEW_HIDDEN audit', async () => {
    const { service, tx, audit, notifications } = makeService();
    arrangeModeration(tx, 'PUBLISHED');

    const result = await service.hideForAdmin(ADMIN, REVIEW_ID, '  Nội dung quảng cáo  ');

    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({ where: { id: REVIEW_ID, status: 'PUBLISHED' }, data: { status: 'HIDDEN' } });
    expect(result).toEqual(expect.objectContaining({ id: REVIEW_ID, status: 'HIDDEN' }));
    expect(result).not.toHaveProperty('userId');
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: ADMIN.sub,
        action: 'REVIEW_HIDDEN',
        resource: 'VehicleReview',
        resourceId: REVIEW_ID,
        meta: { vehicleModelId: MODEL_ID, from: 'PUBLISHED', to: 'HIDDEN', reason: 'Nội dung quảng cáo' },
      }),
    );
    // The author learns why their review disappeared.
    expect(notifications.notify).toHaveBeenCalledWith(
      CUSTOMER.sub,
      'REVIEW_HIDDEN',
      expect.any(String),
      expect.stringContaining('Nội dung quảng cáo'),
      '/me?tab=reviews',
      tx,
    );
  });

  it('refuses to hide a review without an operator reason', async () => {
    const { service, tx } = makeService();
    arrangeModeration(tx, 'PUBLISHED');
    for (const reason of ['', '   ', 'ab']) {
      const error = await captureError(service.hideForAdmin(ADMIN, REVIEW_ID, reason));
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as Error).message).toBe(REVIEW_ERRORS.reasonRequired);
    }
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
  });

  it('publishes a HIDDEN review through one conditional transition and writes REVIEW_PUBLISHED audit', async () => {
    const { service, tx, audit } = makeService();
    arrangeModeration(tx, 'HIDDEN');

    const result = await service.publishForAdmin(ADMIN, REVIEW_ID);

    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({ where: { id: REVIEW_ID, status: 'HIDDEN' }, data: { status: 'PUBLISHED' } });
    expect(result).toEqual(expect.objectContaining({ id: REVIEW_ID, status: 'PUBLISHED' }));
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actorId: ADMIN.sub, action: 'REVIEW_PUBLISHED', meta: { vehicleModelId: MODEL_ID, from: 'HIDDEN', to: 'PUBLISHED' } }),
    );
  });

  it('keeps the existing admin reply when a review is hidden and when it is published again', async () => {
    const { service, tx } = makeService();
    const repliedAt = new Date('2026-12-10T09:30:00.000Z');
    tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, status: 'PUBLISHED', vehicleModelId: MODEL_ID, userId: CUSTOMER.sub });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
    tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(
      reviewRow({ status: 'HIDDEN', adminReply: 'Phản hồi lịch sử.', adminRepliedAt: repliedAt }),
    );

    const hidden = await service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ');

    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({
      where: { id: REVIEW_ID, status: 'PUBLISHED' },
      data: { status: 'HIDDEN' },
    });
    expect(hidden).toEqual(
      expect.objectContaining({ status: 'HIDDEN', adminReply: 'Phản hồi lịch sử.', adminRepliedAt: repliedAt }),
    );
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('fails closed for moderation role %s before querying', async (role) => {
    const { service, prisma, tx } = makeService();

    const error = await captureError(service.hideForAdmin({ ...ADMIN, role }, REVIEW_ID, 'Lý do hợp lệ'));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.vehicleReview.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['hide', 'HIDDEN'],
    ['publish', 'PUBLISHED'],
  ])('rejects a repeated %s transition from %s with REVIEW_INVALID_STATE', async (operation, status) => {
    const { service, tx, audit } = makeService();
    arrangeModeration(tx, status);

    const error = await captureError(operation === 'hide' ? service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ') : service.publishForAdmin(ADMIN, REVIEW_ID));

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.invalidState);
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not audit when a concurrent moderator wins the transition race', async () => {
    const { service, tx, audit } = makeService();
    arrangeModeration(tx, 'PUBLISHED', 0);

    const error = await captureError(service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ'));

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.invalidState);
    expect(tx.vehicleReview.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns the machine-prefixed Vietnamese 404 for a missing moderation target', async () => {
    const { service, tx } = makeService();
    tx.vehicleReview.findUnique.mockResolvedValue(null);

    const error = await captureError(service.hideForAdmin(ADMIN, 'missing', 'Lý do hợp lệ'));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.notFound);
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
  });
});

describe('ReviewsService admin moderation queue', () => {
  function adminRow(overrides: Record<string, unknown> = {}) {
    return {
      id: REVIEW_ID,
      rating: 5,
      title: 'Xe rất êm',
      body: 'Sau hai tháng sử dụng, xe vận hành ổn định và chi phí sạc thấp.',
      status: 'PUBLISHED',
      createdAt: NOW,
      updatedAt: NOW,
      user: { id: CUSTOMER.sub, name: 'Nguyễn Văn An', email: 'an@example.vn' },
      vehicleModel: { id: MODEL_ID, name: 'LV5 SUV' },
      ...overrides,
    };
  }

  it('returns the paginated queue with real reviewer identity, vehicle model and honest excerpts', async () => {
    const { service, prisma } = makeService();
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue([adminRow()]);
    (prisma.vehicleReview.count as unknown as jest.Mock).mockResolvedValue(41);

    const result = await service.listForAdmin(ADMIN, { page: 2, limit: 20 });

    expect(prisma.vehicleReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: 20,
        take: 20,
      }),
    );
    expect(prisma.vehicleReview.count).toHaveBeenCalledWith({ where: {} });
    expect(result.meta).toEqual({ page: 2, limit: 20, total: 41, pages: 3 });
    const row = result.data[0] as Record<string, unknown>;
    // Admin deliberately sees the unmasked identity — unlike the public serialization.
    expect(row.reviewer).toEqual({ id: CUSTOMER.sub, name: 'Nguyễn Văn An', email: 'an@example.vn' });
    expect(row.vehicleModel).toEqual({ id: MODEL_ID, name: 'LV5 SUV' });
    expect(row.bodyExcerpt).toBe(row.body);
    expect(row).not.toHaveProperty('userId');
    expect(row).not.toHaveProperty('user');
    expect(row).not.toHaveProperty('vehicleModelId');
  });

  it('includes the existing official reply fields on admin rows (null when absent)', async () => {
    const repliedAt = new Date('2026-12-10T09:30:00.000Z');
    const { service, prisma } = makeService();
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue([
      adminRow({
        id: 'review-replied',
        adminReply: 'Cảm ơn anh đã tin chọn Lạc Việt EV.',
        adminRepliedAt: repliedAt,
      }),
      adminRow({ id: 'review-plain', adminReply: null, adminRepliedAt: null }),
    ]);
    (prisma.vehicleReview.count as unknown as jest.Mock).mockResolvedValue(2);

    const result = await service.listForAdmin(ADMIN, {});

    expect(result.data[0]).toEqual(
      expect.objectContaining({
        id: 'review-replied',
        adminReply: 'Cảm ơn anh đã tin chọn Lạc Việt EV.',
        adminRepliedAt: repliedAt,
      }),
    );
    expect(result.data[1]).toEqual(
      expect.objectContaining({ id: 'review-plain', adminReply: null, adminRepliedAt: null }),
    );
  });

  it('applies the exact status filter when given', async () => {
    const { service, prisma } = makeService();
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue([]);
    (prisma.vehicleReview.count as unknown as jest.Mock).mockResolvedValue(0);

    const result = await service.listForAdmin(ADMIN, { status: 'HIDDEN' });

    expect(prisma.vehicleReview.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { status: 'HIDDEN' }, skip: 0, take: 10 }));
    expect(result.meta).toEqual({ page: 1, limit: 10, total: 0, pages: 0 });
  });

  it('cuts long bodies at a word boundary with an ellipsis but always ships the full body', async () => {
    const { service, prisma } = makeService();
    const longBody = `${'xe tốt, '.repeat(40)}cuối cùng`;
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue([adminRow({ body: longBody })]);
    (prisma.vehicleReview.count as unknown as jest.Mock).mockResolvedValue(1);

    const result = await service.listForAdmin(ADMIN, {});
    const row = result.data[0] as { body: string; bodyExcerpt: string };

    expect(row.body).toBe(longBody);
    expect(row.bodyExcerpt.length).toBeLessThanOrEqual(REVIEW_ADMIN_EXCERPT_LENGTH + 1);
    expect(row.bodyExcerpt.endsWith('…')).toBe(true);
    const prefix = row.bodyExcerpt.slice(0, -1);
    expect(longBody.startsWith(prefix)).toBe(true);
    // The cut never lands mid-word: the original body continues with a space exactly where the excerpt stops.
    expect(longBody.charAt(prefix.length)).toBe(' ');
  });

  it('keeps short bodies unaltered in the excerpt without a fake ellipsis', async () => {
    const { service, prisma } = makeService();
    const shortBody = 'Xe êm và tiết kiệm.';
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue([adminRow({ body: shortBody })]);
    (prisma.vehicleReview.count as unknown as jest.Mock).mockResolvedValue(1);

    const result = await service.listForAdmin(ADMIN, {});

    expect((result.data[0] as { bodyExcerpt: string }).bodyExcerpt).toBe(shortBody);
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('fails closed for queue role %s before querying', async (role) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.listForAdmin({ ...ADMIN, role }, {}));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(prisma.vehicleReview.findMany).not.toHaveBeenCalled();
  });

  it.each(['PUBLISHED, HIDDEN', 'published', 'ARCHIVED', '', 42])('rejects the invalid status filter %s before querying', async (status) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.listForAdmin(ADMIN, { status: status as never }));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.statusFilterInvalid);
    expect(prisma.vehicleReview.findMany).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination before querying', async () => {
    const { service, prisma } = makeService();

    const error = await captureError(service.listForAdmin(ADMIN, { page: 0 }));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.paginationInvalid);
    expect(prisma.vehicleReview.findMany).not.toHaveBeenCalled();
  });
});

describe('ReviewsService admin replies', () => {
  function repliedAdminRow(overrides: Record<string, unknown> = {}) {
    return {
      id: REVIEW_ID,
      rating: 5,
      title: 'Xe rất êm',
      body: 'Sau hai tháng sử dụng, xe vận hành ổn định.',
      status: 'PUBLISHED',
      adminReply: null,
      adminRepliedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      user: { id: CUSTOMER.sub, name: 'Nguyễn Văn An', email: 'an@example.vn' },
      vehicleModel: { id: MODEL_ID, name: 'LV5 SUV' },
      ...overrides,
    };
  }

  function arrangeReplyTarget(tx: ReturnType<typeof makeService>['tx'], overrides: Record<string, unknown> = {}) {
    tx.vehicleReview.findUnique.mockResolvedValue({
      id: REVIEW_ID,
      vehicleModelId: MODEL_ID,
      adminReply: null,
      ...overrides,
    });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
  }

  it('trims, stores plain text as-is, sets adminRepliedAt and audits REVIEW_REPLIED without reply prose', async () => {
    const { service, tx, audit } = makeService();
    arrangeReplyTarget(tx);
    const reply = '  <b>Cảm ơn</b> anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.  ';
    tx.vehicleReview.findUniqueOrThrow.mockImplementation(async () => {
      const data = tx.vehicleReview.updateMany.mock.calls[0][0].data as { adminReply: string; adminRepliedAt: Date };
      return repliedAdminRow({ adminReply: data.adminReply, adminRepliedAt: data.adminRepliedAt });
    });

    const result = await service.replyForAdmin(ADMIN, REVIEW_ID, reply);

    const data = tx.vehicleReview.updateMany.mock.calls[0][0].data as { adminReply: string; adminRepliedAt: Date };
    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({
      where: { id: REVIEW_ID },
      data: expect.objectContaining({
        adminReply: '<b>Cảm ơn</b> anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.',
      }),
    });
    expect(data.adminReply).toBe('<b>Cảm ơn</b> anh đã tin chọn Lạc Việt EV.\nĐội ngũ sẽ liên hệ hỗ trợ.');
    expect(data.adminRepliedAt).toBeInstanceOf(Date);
    expect(result).toEqual(
      expect.objectContaining({
        id: REVIEW_ID,
        adminReply: data.adminReply,
        adminRepliedAt: data.adminRepliedAt,
        bodyExcerpt: 'Sau hai tháng sử dụng, xe vận hành ổn định.',
      }),
    );
    expect(result).not.toHaveProperty('userId');
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: ADMIN.sub,
        action: 'REVIEW_REPLIED',
        resource: 'VehicleReview',
        resourceId: REVIEW_ID,
        meta: { vehicleModelId: MODEL_ID, length: data.adminReply.length },
      }),
    );
    const auditCall = audit.record.mock.calls[0][1] as { meta: Record<string, unknown> };
    expect(JSON.stringify(auditCall.meta)).not.toContain('Cảm ơn');
  });

  it('replaces an existing reply and refreshes adminRepliedAt', async () => {
    const { service, tx } = makeService();
    arrangeReplyTarget(tx, { adminReply: 'Phản hồi cũ', adminRepliedAt: new Date('2026-01-01T00:00:00.000Z') });
    tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(
      repliedAdminRow({
        adminReply: 'Phản hồi mới đầy đủ.',
        adminRepliedAt: new Date('2026-12-30T10:00:00.000Z'),
      }),
    );

    const result = await service.replyForAdmin(ADMIN, REVIEW_ID, '  Phản hồi mới đầy đủ.  ');

    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({
      where: { id: REVIEW_ID },
      data: { adminReply: 'Phản hồi mới đầy đủ.', adminRepliedAt: expect.any(Date) },
    });
    expect(result).toEqual(
      expect.objectContaining({
        adminReply: 'Phản hồi mới đầy đủ.',
        adminRepliedAt: new Date('2026-12-30T10:00:00.000Z'),
      }),
    );
  });

  it.each([
    undefined,
    null,
    42,
    true,
    { text: 'Cảm ơn anh.' },
    ['Cảm ơn anh.'],
    '   ',
    'ab',
    '  ab  ',
    'x'.repeat(REVIEW_REPLY_MAX_LENGTH + 1),
  ])('fails closed on invalid reply input %# before opening a transaction', async (reply) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.replyForAdmin(ADMIN, REVIEW_ID, reply));

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.replyInvalid);
    expect((error as Error).message).toContain('REVIEW_REPLY_INVALID');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepts the minimum and maximum reply lengths after trimming', async () => {
    for (const reply of ['abc', 'x'.repeat(REVIEW_REPLY_MAX_LENGTH)]) {
      const { service, tx } = makeService();
      arrangeReplyTarget(tx);
      tx.vehicleReview.findUniqueOrThrow.mockImplementation(async () => {
        const data = tx.vehicleReview.updateMany.mock.calls[0][0].data as { adminReply: string; adminRepliedAt: Date };
        return repliedAdminRow({ adminReply: data.adminReply, adminRepliedAt: data.adminRepliedAt });
      });

      const result = await service.replyForAdmin(ADMIN, REVIEW_ID, `  ${reply}  `);

      expect(result.adminReply).toBe(reply);
      expect(reply.length).toBeGreaterThanOrEqual(REVIEW_REPLY_MIN_LENGTH);
      expect(reply.length).toBeLessThanOrEqual(REVIEW_REPLY_MAX_LENGTH);
    }
  });

  it.each(['CUSTOMER', 'SELLER', 'DEALER_MANAGER'])('fails closed for reply role %s before querying', async (role) => {
    const { service, prisma } = makeService();

    const error = await captureError(service.replyForAdmin({ ...ADMIN, role }, REVIEW_ID, 'Cảm ơn anh.'));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns REVIEW_NOT_FOUND for a missing reply target and does not audit', async () => {
    const { service, tx, audit } = makeService();
    tx.vehicleReview.findUnique.mockResolvedValue(null);

    const error = await captureError(service.replyForAdmin(ADMIN, 'missing', 'Cảm ơn anh.'));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.notFound);
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not audit when a concurrent delete wins the reply write race', async () => {
    const { service, tx, audit } = makeService();
    arrangeReplyTarget(tx);
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 0 });

    const error = await captureError(service.replyForAdmin(ADMIN, REVIEW_ID, 'Cảm ơn anh.'));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.notFound);
    expect(tx.vehicleReview.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('clears adminReply/adminRepliedAt and audits REVIEW_REPLY_REMOVED', async () => {
    const { service, tx, audit } = makeService();
    arrangeReplyTarget(tx, { adminReply: 'Phản hồi cũ' });
    tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(repliedAdminRow({ adminReply: null, adminRepliedAt: null }));

    const result = await service.removeReplyForAdmin(ADMIN, REVIEW_ID);

    expect(tx.vehicleReview.updateMany).toHaveBeenCalledWith({
      where: { id: REVIEW_ID },
      data: { adminReply: null, adminRepliedAt: null },
    });
    expect(result).toEqual(expect.objectContaining({ id: REVIEW_ID, adminReply: null, adminRepliedAt: null }));
    expect(audit.record).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actorId: ADMIN.sub,
        action: 'REVIEW_REPLY_REMOVED',
        resource: 'VehicleReview',
        resourceId: REVIEW_ID,
        meta: { vehicleModelId: MODEL_ID, hadReply: true },
      }),
    );
  });

  it('removing a reply on a missing review returns 404 and non-admin roles fail closed', async () => {
    const { service, tx, prisma, audit } = makeService();

    const forbidden = await captureError(service.removeReplyForAdmin({ ...ADMIN, role: 'CUSTOMER' }, REVIEW_ID));
    expect(forbidden).toBeInstanceOf(ForbiddenException);
    expect((forbidden as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    tx.vehicleReview.findUnique.mockResolvedValue(null);
    const missing = await captureError(service.removeReplyForAdmin(ADMIN, 'missing'));
    expect(missing).toBeInstanceOf(NotFoundException);
    expect((missing as Error).message).toBe(REVIEW_ERRORS.notFound);
    expect(tx.vehicleReview.updateMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('does not audit when a concurrent delete wins the reply removal race', async () => {
    const { service, tx, audit } = makeService();
    arrangeReplyTarget(tx, { adminReply: 'Phản hồi cũ' });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 0 });

    const error = await captureError(service.removeReplyForAdmin(ADMIN, REVIEW_ID));

    expect(error).toBeInstanceOf(NotFoundException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.notFound);
    expect(tx.vehicleReview.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('ReviewsService customer psychology report', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function psychologyRow(rating: number, body: string, overrides: Record<string, unknown> = {}) {
    return {
      rating,
      body,
      createdAt: NOW,
      vehicleModel: { id: MODEL_ID, name: 'LV-5 SUV', slug: 'lv-5-suv', category: 'SUV' },
      ...overrides,
    };
  }

  function seedPsychologyRows(prisma: ReturnType<typeof makeService>['prisma']) {
    const findMany = prisma.vehicleReview.findMany as unknown as jest.Mock;
    findMany.mockResolvedValue([
      psychologyRow(5, 'Pin đi hơn 400 km, gia đình tôi rất hài lòng vì không gian rộng và an toàn.'),
      psychologyRow(2, 'Giá hơi cao, dịch vụ đại lý chậm và thủ tục giao xe mất gần hai tuần.'),
    ]);
    return findMany;
  }

  function repliedAdminRow(overrides: Record<string, unknown> = {}) {
    return {
      id: REVIEW_ID,
      rating: 5,
      title: 'Xe rất êm',
      body: 'Sau hai tháng sử dụng, xe vận hành ổn định.',
      status: 'PUBLISHED',
      adminReply: 'Cảm ơn anh.',
      adminRepliedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
      user: { id: CUSTOMER.sub, name: 'Nguyễn Văn An', email: 'an@example.vn' },
      vehicleModel: { id: MODEL_ID, name: 'LV5 SUV' },
      ...overrides,
    };
  }

  it('fails closed for non-admin roles before querying', async () => {
    const { service, prisma } = makeService();

    const error = await captureError(service.psychologyReport({ ...ADMIN, role: 'CUSTOMER' }));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(prisma.vehicleReview.findMany).not.toHaveBeenCalled();
  });

  it('groups published verified reviews per model with the shared digest', async () => {
    const { service, prisma } = makeService();
    (prisma.vehicleReview.findMany as unknown as jest.Mock).mockResolvedValue([
      psychologyRow(5, 'Pin đi hơn 400 km, gia đình tôi rất hài lòng vì không gian rộng và an toàn.'),
      psychologyRow(2, 'Giá hơi cao, dịch vụ đại lý chậm và thủ tục giao xe mất gần hai tuần.'),
    ]);

    const report = await service.psychologyReport(ADMIN);

    expect(prisma.vehicleReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', vehicleModel: { status: 'PUBLISHED' } },
        take: 3_000,
      }),
    );
    expect(report.totals).toMatchObject({ models: 1, reviews: 2 });
    expect(report.models[0]).toMatchObject({ id: MODEL_ID, name: 'LV-5 SUV', count: 2 });
    const model = report.models[0] as { digestParagraphs: string[]; aspects: Array<{ key: string }> };
    expect(model.digestParagraphs[0]).toContain('Khách hàng đã mua LV-5 SUV');
    expect(model.aspects.map((aspect) => aspect.key)).toEqual(expect.arrayContaining(['family', 'price']));
    // Reviewer identity is never part of the report.
    expect(JSON.stringify(report)).not.toContain('@');
  });

  it('serves repeated calls from cache without re-querying and returns an independent equal copy', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(1_000);
    const { service, prisma } = makeService();
    const findMany = seedPsychologyRows(prisma);

    const first = await service.psychologyReport(ADMIN);
    const second = await service.psychologyReport(ADMIN);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);

    // Callers cannot poison the cached report through mutation.
    first.totals.reviews = 999;
    const third = await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(third.totals.reviews).toBe(2);
  });

  it('re-queries after the cache TTL expires', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    const { service, prisma } = makeService();
    const findMany = seedPsychologyRows(prisma);

    await service.psychologyReport(ADMIN);
    now.mockReturnValue(10_000 + PSYCHOLOGY_REPORT_CACHE_TTL_MS - 1);
    await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(1);

    now.mockReturnValue(10_000 + PSYCHOLOGY_REPORT_CACHE_TTL_MS);
    await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('keeps throwing for non-admin callers without reading the populated cache', async () => {
    const { service, prisma } = makeService();
    const findMany = seedPsychologyRows(prisma);
    await service.psychologyReport(ADMIN);

    const error = await captureError(service.psychologyReport({ ...ADMIN, role: 'CUSTOMER' }));

    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as Error).message).toBe(REVIEW_ERRORS.forbidden);
    expect(findMany).toHaveBeenCalledTimes(1);
    await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('does not repopulate stale cache when a mutation commits while a report read is in flight', async () => {
    const { service, prisma, tx } = makeService();
    const findMany = seedPsychologyRows(prisma);
    let resolveRead: ((rows: unknown[]) => void) | undefined;
    findMany.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveRead = resolve;
        }),
    );

    // Start a report read before the mutation; its query is still pending.
    const staleRead = service.psychologyReport(ADMIN);

    tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, status: 'PUBLISHED', vehicleModelId: MODEL_ID, userId: CUSTOMER.sub });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
    tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(reviewRow({ status: 'HIDDEN' }));
    await service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ');

    // The old query resolves after invalidation: the caller gets its response,
    // but it must not be written back into the cache.
    resolveRead!([
      psychologyRow(5, 'Pin đi hơn 400 km, gia đình tôi rất hài lòng vì không gian rộng và an toàn.'),
      psychologyRow(2, 'Giá hơi cao, dịch vụ đại lý chậm và thủ tục giao xe mất gần hai tuần.'),
    ]);
    await staleRead;

    await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  type MutationCase = {
    name: string;
    arrange: (ctx: ReturnType<typeof makeService>) => void;
    mutate: (service: ReviewsService) => Promise<unknown>;
  };

  const mutationCases: MutationCase[] = [
    {
      name: 'create',
      arrange: ({ tx }) => arrangeCreateEligible(tx),
      mutate: (service) => service.create(CUSTOMER.sub, MODEL_ID, createInput),
    },
    {
      name: 'updateOwn',
      arrange: ({ tx }) => {
        tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, userId: CUSTOMER.sub, status: 'PUBLISHED', vehicleModelId: MODEL_ID });
        tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
        tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(reviewRow());
      },
      mutate: (service) => service.updateOwn(CUSTOMER.sub, REVIEW_ID, { rating: 4 } as UpdateReviewDto),
    },
    {
      name: 'deleteOwn',
      arrange: ({ tx }) => {
        tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, userId: CUSTOMER.sub, status: 'PUBLISHED', vehicleModelId: MODEL_ID });
        tx.vehicleReview.deleteMany.mockResolvedValue({ count: 1 });
      },
      mutate: (service) => service.deleteOwn(CUSTOMER.sub, REVIEW_ID),
    },
    {
      name: 'replyForAdmin',
      arrange: ({ tx }) => {
        tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, vehicleModelId: MODEL_ID, adminReply: null });
        tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
        tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(repliedAdminRow());
      },
      mutate: (service) => service.replyForAdmin(ADMIN, REVIEW_ID, 'Cảm ơn anh.'),
    },
    {
      name: 'removeReplyForAdmin',
      arrange: ({ tx }) => {
        tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, vehicleModelId: MODEL_ID, adminReply: 'Cảm ơn anh.' });
        tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
        tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(repliedAdminRow({ adminReply: null, adminRepliedAt: null }));
      },
      mutate: (service) => service.removeReplyForAdmin(ADMIN, REVIEW_ID),
    },
    {
      name: 'hideForAdmin',
      arrange: ({ tx }) => {
        tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, status: 'PUBLISHED', vehicleModelId: MODEL_ID, userId: CUSTOMER.sub });
        tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
        tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(reviewRow({ status: 'HIDDEN' }));
      },
      mutate: (service) => service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ'),
    },
    {
      name: 'publishForAdmin',
      arrange: ({ tx }) => {
        tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, status: 'HIDDEN', vehicleModelId: MODEL_ID, userId: CUSTOMER.sub });
        tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
        tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(reviewRow({ status: 'PUBLISHED' }));
      },
      mutate: (service) => service.publishForAdmin(ADMIN, REVIEW_ID),
    },
  ];

  it.each(mutationCases)('invalidates the cached report after successful $name', async ({ arrange, mutate }) => {
    const ctx = makeService();
    const findMany = seedPsychologyRows(ctx.prisma);
    arrange(ctx);

    await ctx.service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(1);

    await mutate(ctx.service);
    await ctx.service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('does not invalidate the cache when a mutation fails', async () => {
    const { service, prisma, tx } = makeService();
    const findMany = seedPsychologyRows(prisma);
    tx.vehicleReview.findUnique.mockResolvedValue({ id: REVIEW_ID, status: 'PUBLISHED', vehicleModelId: MODEL_ID, userId: CUSTOMER.sub });
    tx.vehicleReview.updateMany.mockResolvedValue({ count: 0 });

    await service.psychologyReport(ADMIN);
    const error = await captureError(service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ'));
    expect(error).toBeInstanceOf(ConflictException);

    await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('does not invalidate the cache when a failed create throws before commit', async () => {
    const { service, prisma, tx } = makeService();
    const findMany = seedPsychologyRows(prisma);
    tx.vehicleModel.findUnique.mockResolvedValue({ id: MODEL_ID });
    tx.vehicleReview.findUnique.mockResolvedValue({ id: 'existing-review' });

    await service.psychologyReport(ADMIN);
    const error = await captureError(service.create(CUSTOMER.sub, MODEL_ID, createInput));
    expect(error).toBeInstanceOf(ConflictException);

    await service.psychologyReport(ADMIN);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  describe('cross-replica Redis invalidation', () => {
    function arrangeHiddenModeration(ctx: ReturnType<typeof makeService>) {
      ctx.tx.vehicleReview.findUnique.mockResolvedValue({
        id: REVIEW_ID,
        status: 'PUBLISHED',
        vehicleModelId: MODEL_ID,
        userId: CUSTOMER.sub,
      });
      ctx.tx.vehicleReview.updateMany.mockResolvedValue({ count: 1 });
      ctx.tx.vehicleReview.findUniqueOrThrow.mockResolvedValue(reviewRow({ status: 'HIDDEN' }));
    }

    it('publishes an invalidation carrying a sender id after a successful local mutation', async () => {
      const kv = makeRedis();
      const ctx = makeService(kv.redis);
      const findMany = seedPsychologyRows(ctx.prisma);
      arrangeHiddenModeration(ctx);

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(1);

      await ctx.service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ');

      expect(kv.redis.publish).toHaveBeenCalledTimes(1);
      const [channel, message] = kv.redis.publish.mock.calls[0] as [string, string];
      expect(channel).toBe(PSYCHOLOGY_INVALIDATION_CHANNEL);
      expect(JSON.parse(message)).toEqual({ origin: expect.any(String) });

      // Local cache is still cleared immediately; Redis only notifies peers.
      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(2);
    });

    it('clears the cache when another replica publishes an invalidation message', async () => {
      const kv = makeRedis();
      const ctx = makeService(kv.redis);
      ctx.service.onModuleInit();
      expect(kv.redis.subscribe).toHaveBeenCalledWith(PSYCHOLOGY_INVALIDATION_CHANNEL, expect.any(Function));
      const handler = kv.handlers.get(PSYCHOLOGY_INVALIDATION_CHANNEL)!;
      const findMany = seedPsychologyRows(ctx.prisma);

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(1);

      handler(JSON.stringify({ origin: 'other-replica' }));

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(2);
    });

    it('blocks a stale in-flight report from repopulating cache after a remote invalidation', async () => {
      const kv = makeRedis();
      const ctx = makeService(kv.redis);
      ctx.service.onModuleInit();
      const handler = kv.handlers.get(PSYCHOLOGY_INVALIDATION_CHANNEL)!;
      const findMany = seedPsychologyRows(ctx.prisma);
      let resolveRead: ((rows: unknown[]) => void) | undefined;
      findMany.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRead = resolve;
          }),
      );

      const staleRead = ctx.service.psychologyReport(ADMIN);
      handler(JSON.stringify({ origin: 'other-replica' }));

      resolveRead!([
        psychologyRow(5, 'Pin đi hơn 400 km, gia đình tôi rất hài lòng vì không gian rộng và an toàn.'),
        psychologyRow(2, 'Giá hơi cao, dịch vụ đại lý chậm và thủ tục giao xe mất gần hai tuần.'),
      ]);
      await staleRead;

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(2);
    });

    it('ignores its own echoed invalidation message without dropping a fresh entry', async () => {
      const kv = makeRedis();
      const ctx = makeService(kv.redis);
      ctx.service.onModuleInit();
      const handler = kv.handlers.get(PSYCHOLOGY_INVALIDATION_CHANNEL)!;
      const findMany = seedPsychologyRows(ctx.prisma);
      arrangeHiddenModeration(ctx);

      await ctx.service.psychologyReport(ADMIN); // 1: warm
      await ctx.service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ');
      const ownMessage = (kv.redis.publish.mock.calls[0] as [string, string])[1];
      await ctx.service.psychologyReport(ADMIN); // 2: repopulated after local invalidation

      handler(ownMessage); // own echo must not invalidate again

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(2);
    });

    it('keeps the local-only fallback when Redis is not injected', async () => {
      const ctx = makeService();
      const findMany = seedPsychologyRows(ctx.prisma);
      arrangeHiddenModeration(ctx);

      ctx.service.onModuleInit();
      await ctx.service.psychologyReport(ADMIN);
      await ctx.service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ');
      await ctx.service.psychologyReport(ADMIN);

      expect(findMany).toHaveBeenCalledTimes(2);
      ctx.service.onModuleDestroy();
    });

    it('unsubscribes on module destroy', () => {
      const kv = makeRedis();
      const ctx = makeService(kv.redis);

      ctx.service.onModuleInit();
      expect(kv.redis.subscribe).toHaveBeenCalledTimes(1);
      expect(kv.unsubscribe).not.toHaveBeenCalled();

      ctx.service.onModuleDestroy();
      expect(kv.unsubscribe).toHaveBeenCalledTimes(1);

      ctx.service.onModuleDestroy();
      expect(kv.unsubscribe).toHaveBeenCalledTimes(1);
    });

    it('ignores publish failures and still invalidates the local cache', async () => {
      const kv = makeRedis();
      kv.redis.publish.mockRejectedValue(new Error('redis down'));
      const ctx = makeService(kv.redis);
      const findMany = seedPsychologyRows(ctx.prisma);
      arrangeHiddenModeration(ctx);

      await ctx.service.psychologyReport(ADMIN);
      await expect(ctx.service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ')).resolves.toBeDefined();

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(2);
    });

    it('ignores synchronous publish throws and malformed remote messages', async () => {
      const kv = makeRedis();
      kv.redis.publish.mockImplementation(() => {
        throw new Error('sync redis failure');
      });
      const ctx = makeService(kv.redis);
      ctx.service.onModuleInit();
      const handler = kv.handlers.get(PSYCHOLOGY_INVALIDATION_CHANNEL)!;
      const findMany = seedPsychologyRows(ctx.prisma);
      arrangeHiddenModeration(ctx);

      await ctx.service.psychologyReport(ADMIN);
      await expect(ctx.service.hideForAdmin(ADMIN, REVIEW_ID, 'Lý do hợp lệ')).resolves.toBeDefined();
      await ctx.service.psychologyReport(ADMIN); // repopulates cache

      expect(() => handler('not-json')).not.toThrow();

      await ctx.service.psychologyReport(ADMIN);
      expect(findMany).toHaveBeenCalledTimes(2);
    });
  });
});
