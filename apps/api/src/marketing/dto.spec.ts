import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { validate } from 'class-validator';

import { CreateBannerDto, UpdateBannerDto } from './dto';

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
