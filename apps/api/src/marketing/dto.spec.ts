import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { validate } from 'class-validator';

import { CreateBannerDto, SubscribeNewsletterDto, TrackCampaignEventDto, UnsubscribeNewsletterDto, UpdateBannerDto, ValidateCouponDto } from './dto';

/** The exact pipe main.ts installs globally: DTO failures surface as a 400 Bad Request. */
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

type Metatype = new () => object;

function transform(payload: unknown, metatype: Metatype) {
  return pipe.transform(payload, { type: 'body', metatype: metatype as never });
}

async function expectBadRequest(payload: unknown, metatype: Metatype) {
  const error: unknown = await transform(payload, metatype).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BadRequestException);
  expect((error as BadRequestException).getStatus()).toBe(400);
  return error as BadRequestException;
}

const validCreate = { title: 'Ra mắt LV-9', imageUrl: '/banners/lv-9.jpg' };

const DANGEROUS_URLS = [
  'javascript:alert(document.domain)',
  'JaVaScRiPt:alert(1)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  '//evil.example.com/phish',
  ' javascript:alert(1)',
];

describe('CreateBannerDto URL scheme allowlist', () => {
  it.each(DANGEROUS_URLS)('rejects linkUrl "%s" with a 400 naming linkUrl', async (linkUrl) => {
    const error = await expectBadRequest({ ...validCreate, linkUrl }, CreateBannerDto);
    expect(JSON.stringify(error.getResponse())).toContain('linkUrl');
  });

  it.each(DANGEROUS_URLS)('rejects imageUrl "%s" with a 400 naming imageUrl', async (imageUrl) => {
    const error = await expectBadRequest({ ...validCreate, imageUrl }, CreateBannerDto);
    expect(JSON.stringify(error.getResponse())).toContain('imageUrl');
  });

  it('accepts an https:// linkUrl and a relative /internal linkUrl', async () => {
    const absolute = await transform({ ...validCreate, linkUrl: 'https://autonova.vn/khuyen-mai?utm_campaign=LAUNCH' }, CreateBannerDto);
    expect(absolute).toBeInstanceOf(CreateBannerDto);
    const relative = Object.assign(new CreateBannerDto(), { ...validCreate, linkUrl: '/vehicles/lv-9' });
    expect(await validate(relative)).toHaveLength(0);
  });

  it('accepts an http:// imageUrl and a relative imageUrl', async () => {
    const absolute = await transform({ ...validCreate, imageUrl: 'http://cdn.example.com/banner.png' }, CreateBannerDto);
    expect(absolute).toBeInstanceOf(CreateBannerDto);
    const relative = Object.assign(new CreateBannerDto(), validCreate);
    expect(await validate(relative)).toHaveLength(0);
  });
});

describe('UpdateBannerDto URL scheme allowlist', () => {
  it.each(DANGEROUS_URLS)('rejects linkUrl "%s" with a 400', async (linkUrl) => {
    await expectBadRequest({ linkUrl }, UpdateBannerDto);
  });

  it.each(DANGEROUS_URLS)('rejects imageUrl "%s" with a 400', async (imageUrl) => {
    await expectBadRequest({ imageUrl }, UpdateBannerDto);
  });

  it('accepts an https:// linkUrl, a relative linkUrl and a null linkUrl (clearing)', async () => {
    const absolute = await transform({ linkUrl: 'https://autonova.vn/xe-dien/lv-9' }, UpdateBannerDto);
    expect(absolute).toBeInstanceOf(UpdateBannerDto);
    expect(await validate(Object.assign(new UpdateBannerDto(), { linkUrl: '/cms/chinh-sach' }))).toHaveLength(0);
    expect(await validate(Object.assign(new UpdateBannerDto(), { linkUrl: null }))).toHaveLength(0);
  });
});

describe('public marketing DTO input bounds', () => {
  it('bounds newsletter email and campaignCode', async () => {
    const oversizedButWellFormedEmail = `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(60)}.com`;
    expect(oversizedButWellFormedEmail).toHaveLength(321);

    const email = await expectBadRequest({ email: oversizedButWellFormedEmail }, SubscribeNewsletterDto);
    expect(JSON.stringify(email.getResponse())).toContain('email');

    const campaign = await expectBadRequest({ email: 'ann@example.com', campaignCode: 'x'.repeat(65) }, SubscribeNewsletterDto);
    expect(JSON.stringify(campaign.getResponse())).toContain('campaignCode');

    await expect(transform({ email: 'ann@example.com', campaignCode: 'LAUNCH2026' }, SubscribeNewsletterDto)).resolves.toBeInstanceOf(SubscribeNewsletterDto);
  });

  it('validates the newsletter unsubscribe email with the same bounds', async () => {
    const bad = await expectBadRequest({ email: 'not-an-email' }, UnsubscribeNewsletterDto);
    expect(JSON.stringify(bad.getResponse())).toContain('email');
    await expect(transform({ email: 'ann@example.com' }, UnsubscribeNewsletterDto)).resolves.toBeInstanceOf(UnsubscribeNewsletterDto);
  });

  it('bounds public campaign tracking and coupon-validation identifiers', async () => {
    const track = await expectBadRequest({ campaignCode: 'x'.repeat(65), type: 'CLICKED' }, TrackCampaignEventDto);
    expect(JSON.stringify(track.getResponse())).toContain('campaignCode');

    const code = await expectBadRequest({ code: 'x'.repeat(33), quoteId: 'quote-1' }, ValidateCouponDto);
    expect(JSON.stringify(code.getResponse())).toContain('code');

    const quote = await expectBadRequest({ code: 'TET2026', quoteId: 'x'.repeat(65) }, ValidateCouponDto);
    expect(JSON.stringify(quote.getResponse())).toContain('quoteId');

    await expect(transform({ campaignCode: 'LAUNCH2026', type: 'OPENED' }, TrackCampaignEventDto)).resolves.toBeInstanceOf(TrackCampaignEventDto);
    await expect(transform({ code: 'TET2026', quoteId: 'quote-1' }, ValidateCouponDto)).resolves.toBeInstanceOf(ValidateCouponDto);
  });
});
