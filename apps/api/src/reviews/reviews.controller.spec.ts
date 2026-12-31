import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, HEADERS_METADATA } from '@nestjs/common/constants';

import { AuthGuard } from '../auth/auth.guard';

import {
  CreateReviewDto,
  ListAdminReviewsQueryDto,
  ListReviewsQueryDto,
  ReplyReviewDto,
  ReviewSummaryQueryDto,
  UpdateReviewDto,
} from './dto';
import { AdminReviewsController } from './reviews-admin.controller';
import { ReviewsController } from './reviews.controller';
import {
  REVIEW_BODY_MAX_LENGTH,
  REVIEW_ERRORS,
  REVIEW_MAX_PAGE_SIZE,
  REVIEW_REPLY_MAX_LENGTH,
  REVIEW_REPLY_MIN_LENGTH,
  REVIEW_SUMMARY_MAX_MODELS,
  REVIEW_TITLE_MAX_LENGTH,
} from './reviews.constants';
import { ReviewsService } from './reviews.service';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

const validCreatePayload = {
  rating: 5,
  title: 'Xe rất êm',
  body: 'Sau hai tháng sử dụng, xe vận hành ổn định, trợ lý lái hoạt động tốt và chi phí sạc thấp.',
};

function transform(payload: unknown, metatype: unknown, type: 'body' | 'query' = 'body') {
  return pipe.transform(payload, { type, metatype: metatype as never });
}

async function expectBadRequest(payload: unknown, metatype: unknown, type: 'body' | 'query' = 'body') {
  const error: unknown = await transform(payload, metatype, type).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getStatus()).toBe(400);
  return error as BadRequestException;
}

describe('CreateReviewDto validation', () => {
  it('accepts a valid payload and trims title/body at the trust boundary', async () => {
    const transformed = (await transform(
      { ...validCreatePayload, title: '  Xe rất êm  ', body: `  ${validCreatePayload.body}  ` },
      CreateReviewDto,
    )) as CreateReviewDto;

    expect(transformed).toBeInstanceOf(CreateReviewDto);
    expect(transformed.title).toBe('Xe rất êm');
    expect(transformed.body).toBe(validCreatePayload.body);
  });

  it('accepts a review without the optional title', async () => {
    const payload: Record<string, unknown> = { ...validCreatePayload };
    delete payload.title;
    await expect(transform(payload, CreateReviewDto)).resolves.toBeInstanceOf(CreateReviewDto);
  });

  it.each(['rating', 'body'])('rejects missing required field %s', async (field) => {
    const payload: Record<string, unknown> = { ...validCreatePayload };
    delete payload[field];
    await expectBadRequest(payload, CreateReviewDto);
  });

  it.each([1, 5])('accepts rating edge %s', async (rating) => {
    await expect(transform({ ...validCreatePayload, rating }, CreateReviewDto)).resolves.toBeInstanceOf(CreateReviewDto);
  });

  it.each([0, 6, -1, 4.5, Number.NaN, '5', null])('rejects invalid rating %s with REVIEW_RATING_INVALID', async (rating) => {
    const error = await expectBadRequest({ ...validCreatePayload, rating }, CreateReviewDto);
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_RATING_INVALID');
  });

  it(`accepts title/body length edges ${REVIEW_TITLE_MAX_LENGTH}/${REVIEW_BODY_MAX_LENGTH}`, async () => {
    await expect(
      transform(
        { ...validCreatePayload, title: 't'.repeat(REVIEW_TITLE_MAX_LENGTH), body: 'n'.repeat(REVIEW_BODY_MAX_LENGTH) },
        CreateReviewDto,
      ),
    ).resolves.toBeInstanceOf(CreateReviewDto);
  });

  it('rejects oversize or blank title/body with machine-prefixed vi-VN errors', async () => {
    const longTitle = await expectBadRequest({ ...validCreatePayload, title: 't'.repeat(REVIEW_TITLE_MAX_LENGTH + 1) }, CreateReviewDto);
    expect(JSON.stringify(longTitle.getResponse())).toContain('REVIEW_TITLE_INVALID');
    const blankTitle = await expectBadRequest({ ...validCreatePayload, title: '   ' }, CreateReviewDto);
    expect(JSON.stringify(blankTitle.getResponse())).toContain('REVIEW_TITLE_INVALID');
    const longBody = await expectBadRequest({ ...validCreatePayload, body: 'n'.repeat(REVIEW_BODY_MAX_LENGTH + 1) }, CreateReviewDto);
    expect(JSON.stringify(longBody.getResponse())).toContain('REVIEW_BODY_INVALID');
    const blankBody = await expectBadRequest({ ...validCreatePayload, body: '   ' }, CreateReviewDto);
    expect(JSON.stringify(blankBody.getResponse())).toContain('REVIEW_BODY_INVALID');
  });

  it('rejects explicit null for optional title and non-string body', async () => {
    await expectBadRequest({ ...validCreatePayload, title: null }, CreateReviewDto);
    await expectBadRequest({ ...validCreatePayload, body: 42 }, CreateReviewDto);
  });

  it('rejects forged ownership, target and moderation fields as non-whitelisted input', async () => {
    const error = await expectBadRequest(
      { ...validCreatePayload, userId: 'victim-user', vehicleModelId: 'other-model', status: 'HIDDEN' },
      CreateReviewDto,
    );
    expect(JSON.stringify(error.getResponse())).toMatch(/userId|vehicleModelId|status/);
  });
});

describe('UpdateReviewDto validation', () => {
  it('accepts partial rating/title/body patches and trims strings', async () => {
    const transformed = (await transform({ rating: 4, title: '  Tiêu đề mới ', body: '  Nội dung mới ' }, UpdateReviewDto)) as UpdateReviewDto;
    expect(transformed).toBeInstanceOf(UpdateReviewDto);
    expect(transformed).toEqual(expect.objectContaining({ rating: 4, title: 'Tiêu đề mới', body: 'Nội dung mới' }));
  });

  it('allows an empty object at DTO level so the service can return the domain REVIEW_NOTHING_TO_UPDATE error', async () => {
    await expect(transform({}, UpdateReviewDto)).resolves.toBeInstanceOf(UpdateReviewDto);
  });

  it.each([0, 6, 4.5, '4', null])('rejects invalid patch rating %s', async (rating) => {
    const error = await expectBadRequest({ rating }, UpdateReviewDto);
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_RATING_INVALID');
  });

  it('rejects explicit null for optional patch strings and forged moderation/ownership fields', async () => {
    await expectBadRequest({ title: null }, UpdateReviewDto);
    await expectBadRequest({ body: null }, UpdateReviewDto);
    const error = await expectBadRequest({ rating: 4, status: 'PUBLISHED', userId: 'victim-user' }, UpdateReviewDto);
    expect(JSON.stringify(error.getResponse())).toMatch(/status|userId/);
  });
});

describe('ReplyReviewDto validation', () => {
  it('accepts a valid plain-text reply, trims outer whitespace and preserves internal line breaks', async () => {
    const transformed = (await transform(
      { reply: '  Cảm ơn anh đã tin chọn Lạc Việt EV.\nChúng tôi sẽ liên hệ hỗ trợ.  ' },
      ReplyReviewDto,
    )) as ReplyReviewDto;
    expect(transformed).toBeInstanceOf(ReplyReviewDto);
    expect(transformed.reply).toBe('Cảm ơn anh đã tin chọn Lạc Việt EV.\nChúng tôi sẽ liên hệ hỗ trợ.');
  });

  it('accepts length edges after trimming', async () => {
    for (const reply of [
      'x'.repeat(REVIEW_REPLY_MIN_LENGTH),
      `  ${'x'.repeat(REVIEW_REPLY_MIN_LENGTH)}  `,
      'x'.repeat(REVIEW_REPLY_MAX_LENGTH),
    ]) {
      await expect(transform({ reply }, ReplyReviewDto)).resolves.toBeInstanceOf(ReplyReviewDto);
    }
  });

  it.each([
    {},
    { reply: undefined },
    { reply: null },
    { reply: 42 },
    { reply: ['abc'] },
    { reply: { text: 'abc' } },
    { reply: '' },
    { reply: '   ' },
    { reply: 'ab' },
    { reply: '  ab  ' },
    { reply: 'x'.repeat(REVIEW_REPLY_MAX_LENGTH + 1) },
  ])('rejects invalid reply payload %j with REVIEW_REPLY_INVALID', async (payload) => {
    const error = await expectBadRequest(payload, ReplyReviewDto);
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_REPLY_INVALID');
  });

  it('rejects forged ownership/moderation/timestamp fields as non-whitelisted input', async () => {
    const error = await expectBadRequest(
      { reply: 'Cảm ơn anh đã mua xe.', status: 'PUBLISHED', adminRepliedAt: '2026-01-01T00:00:00.000Z' },
      ReplyReviewDto,
    );
    expect(JSON.stringify(error.getResponse())).toMatch(/status|adminRepliedAt/);
  });
});

describe('ListReviewsQueryDto validation', () => {
  it('transforms numeric query strings and accepts the page/limit edges', async () => {
    const transformed = (await transform({ page: '1', limit: String(REVIEW_MAX_PAGE_SIZE) }, ListReviewsQueryDto, 'query')) as ListReviewsQueryDto;
    expect(transformed).toBeInstanceOf(ListReviewsQueryDto);
    expect(transformed.page).toBe(1);
    expect(transformed.limit).toBe(REVIEW_MAX_PAGE_SIZE);
  });

  it('leaves omitted pagination undefined so the service applies defaults', async () => {
    const transformed = (await transform({}, ListReviewsQueryDto, 'query')) as ListReviewsQueryDto;
    expect(transformed.page).toBeUndefined();
    expect(transformed.limit).toBeUndefined();
  });

  it.each([
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ page: '1.5' }],
    [{ page: 'abc' }],
    [{ limit: '0' }],
    [{ limit: String(REVIEW_MAX_PAGE_SIZE + 1) }],
    [{ limit: '1.5' }],
    [{ limit: 'abc' }],
  ])('rejects invalid pagination query %s with REVIEW_PAGINATION_INVALID', async (query) => {
    const error = await expectBadRequest(query, ListReviewsQueryDto, 'query');
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_PAGINATION_INVALID');
  });
});

describe('ListAdminReviewsQueryDto validation', () => {
  it('accepts an empty query and both moderation statuses, inheriting pagination transforms', async () => {
    const empty = (await transform({}, ListAdminReviewsQueryDto, 'query')) as ListAdminReviewsQueryDto;
    expect(empty).toBeInstanceOf(ListAdminReviewsQueryDto);
    expect(empty.status).toBeUndefined();

    for (const status of ['PUBLISHED', 'HIDDEN']) {
      const transformed = (await transform({ status, page: '2', limit: '20' }, ListAdminReviewsQueryDto, 'query')) as ListAdminReviewsQueryDto;
      expect(transformed.status).toBe(status);
      expect(transformed.page).toBe(2);
      expect(transformed.limit).toBe(20);
    }
  });

  it.each([['published'], ['ARCHIVED'], ['PUBLISHED,HIDDEN'], [42], [null]])(
    'rejects invalid status filter %s with REVIEW_STATUS_FILTER_INVALID',
    async (status) => {
      const error = await expectBadRequest({ status }, ListAdminReviewsQueryDto, 'query');
      expect(JSON.stringify(error.getResponse())).toContain('REVIEW_STATUS_FILTER_INVALID');
    },
  );

  it('still rejects invalid pagination through the inherited validators', async () => {
    const error = await expectBadRequest({ status: 'HIDDEN', page: '0' }, ListAdminReviewsQueryDto, 'query');
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_PAGINATION_INVALID');
  });
});

describe('ReviewSummaryQueryDto validation', () => {
  it('splits comma-separated modelIds, trims tokens and dedupes duplicates', async () => {
    const transformed = (await transform(
      { modelIds: ' model-1 , model-2,model-1 ' },
      ReviewSummaryQueryDto,
      'query',
    )) as ReviewSummaryQueryDto;
    expect(transformed).toBeInstanceOf(ReviewSummaryQueryDto);
    expect(transformed.modelIds).toEqual(['model-1', 'model-2']);
  });

  it('accepts exactly the cap of unique ids', async () => {
    const ids = Array.from({ length: REVIEW_SUMMARY_MAX_MODELS }, (_, index) => `model-${index}`);
    const transformed = (await transform({ modelIds: ids.join(',') }, ReviewSummaryQueryDto, 'query')) as ReviewSummaryQueryDto;
    expect(transformed.modelIds).toHaveLength(REVIEW_SUMMARY_MAX_MODELS);
  });

  it.each([
    [{}],
    [{ modelIds: '' }],
    [{ modelIds: '   ' }],
    [{ modelIds: 'model-1,' }],
    [{ modelIds: 'model 1' }],
    [{ modelIds: '../etc/passwd' }],
    [{ modelIds: 'model-1;DROP TABLE' }],
    [{ modelIds: 42 }],
    [{ modelIds: ['model-1', 'model-2'] }],
    [{ modelIds: 'x'.repeat(65) }],
  ])('rejects invalid or empty modelIds %j with REVIEW_MODEL_IDS_INVALID', async (query) => {
    const error = await expectBadRequest(query, ReviewSummaryQueryDto, 'query');
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_MODEL_IDS_INVALID');
  });

  it('rejects more than the cap with REVIEW_MODEL_IDS_INVALID', async () => {
    const ids = Array.from({ length: REVIEW_SUMMARY_MAX_MODELS + 1 }, (_, index) => `model-${index}`);
    const error = await expectBadRequest({ modelIds: ids.join(',') }, ReviewSummaryQueryDto, 'query');
    expect(JSON.stringify(error.getResponse())).toContain('REVIEW_MODEL_IDS_INVALID');
  });
});

describe('reviews controllers forward the authenticated user and validated input', () => {
  const customer = { sub: 'customer-1', email: 'customer@example.vn', role: 'CUSTOMER' };
  const admin = { sub: 'admin-1', email: 'admin@example.vn', role: 'ADMIN' };

  it('protects GET /me/reviews with AuthGuard', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, ReviewsController.prototype.listOwn) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
  });

  it('forwards customer create/list/edit/delete calls', async () => {
    const service = {
      create: jest.fn().mockResolvedValue({ id: 'review-1' }),
      listPublic: jest.fn().mockResolvedValue({ data: [] }),
      modelSummaries: jest.fn().mockResolvedValue({ data: [] }),
      listOwn: jest.fn().mockResolvedValue([]),
      updateOwn: jest.fn().mockResolvedValue({ id: 'review-1' }),
      deleteOwn: jest.fn().mockResolvedValue({ id: 'review-1', deleted: true }),
    } as unknown as ReviewsService;
    const controller = new ReviewsController(service);
    const patch = { rating: 4 } as UpdateReviewDto;

    await controller.create(customer, 'model-1', validCreatePayload as CreateReviewDto);
    expect(service.create).toHaveBeenCalledWith(customer.sub, 'model-1', validCreatePayload);
    await controller.listPublic('model-1', { page: 2, limit: 20 } as ListReviewsQueryDto);
    expect(service.listPublic).toHaveBeenCalledWith('model-1', 2, 20);
    await controller.summary({ modelIds: ['model-1', 'model-2'] } as ReviewSummaryQueryDto);
    expect(service.modelSummaries).toHaveBeenCalledWith(['model-1', 'model-2']);
    await controller.listOwn(customer);
    expect(service.listOwn).toHaveBeenCalledWith(customer.sub);
    await controller.updateOwn(customer, 'review-1', patch);
    expect(service.updateOwn).toHaveBeenCalledWith(customer.sub, 'review-1', patch);
    await controller.deleteOwn(customer, 'review-1');
    expect(service.deleteOwn).toHaveBeenCalledWith(customer.sub, 'review-1');
  });

  it('forwards admin hide/publish moderation calls', async () => {
    const service = {
      hideForAdmin: jest.fn().mockResolvedValue({ status: 'HIDDEN' }),
      publishForAdmin: jest.fn().mockResolvedValue({ status: 'PUBLISHED' }),
    } as unknown as ReviewsService;
    const controller = new AdminReviewsController(service);

    await controller.hide(admin, 'review-1', { reason: 'Nội dung quảng cáo' });
    expect(service.hideForAdmin).toHaveBeenCalledWith(admin, 'review-1', 'Nội dung quảng cáo');
    await controller.publish(admin, 'review-1');
    expect(service.publishForAdmin).toHaveBeenCalledWith(admin, 'review-1');
  });

  it('forwards admin reply set and clear calls', async () => {
    const service = {
      replyForAdmin: jest.fn().mockResolvedValue({ id: 'review-1', adminReply: 'Cảm ơn anh.' }),
      removeReplyForAdmin: jest.fn().mockResolvedValue({ id: 'review-1', adminReply: null }),
    } as unknown as ReviewsService;
    const controller = new AdminReviewsController(service);

    await controller.reply(admin, 'review-1', { reply: 'Cảm ơn anh.' });
    expect(service.replyForAdmin).toHaveBeenCalledWith(admin, 'review-1', 'Cảm ơn anh.');
    await controller.removeReply(admin, 'review-1');
    expect(service.removeReplyForAdmin).toHaveBeenCalledWith(admin, 'review-1');
  });

  it('protects GET /admin/reviews with AuthGuard and forwards the validated query', async () => {
    // The guard lives at controller-class level, covering list + hide + publish together.
    const guards = (Reflect.getMetadata(GUARDS_METADATA, AdminReviewsController) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);

    const service = {
      listForAdmin: jest.fn().mockResolvedValue({ data: [], meta: { page: 2, limit: 20, total: 0, pages: 0 } }),
    } as unknown as ReviewsService;
    const controller = new AdminReviewsController(service);
    const query = { page: 2, limit: 20, status: 'HIDDEN' } as ListAdminReviewsQueryDto;

    await controller.list(admin, query);
    expect(service.listForAdmin).toHaveBeenCalledWith(admin, query);
  });

  it('sets a private short-lived Cache-Control header on admin psychology and keeps the class guards', async () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, AdminReviewsController) ?? []) as unknown[];
    expect(guards).toContain(AuthGuard);
    const headers = (Reflect.getMetadata(HEADERS_METADATA, AdminReviewsController.prototype.psychology) ?? []) as Array<{
      name: string;
      value: string;
    }>;
    expect(headers).toContainEqual({
      name: 'Cache-Control',
      value: 'private, no-store',
    });

    const service = { psychologyReport: jest.fn().mockResolvedValue({ totals: {} }) } as unknown as ReviewsService;
    const controller = new AdminReviewsController(service);
    await controller.psychology(admin);
    expect(service.psychologyReport).toHaveBeenCalledWith(admin);
  });
});
