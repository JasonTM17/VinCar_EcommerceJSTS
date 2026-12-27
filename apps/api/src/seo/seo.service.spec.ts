import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SeoController } from './seo.controller';
import { SeoService } from './seo.service';

const LONG_TEXT = 'Nội dung chi tiết về chính sách bảo hành, hướng dẫn đặt cọc, thuê pin và lái thử xe điện Lạc Việt EV. '.repeat(5);
const DESCRIPTION_OK = 'Mô tả SEO rõ ràng, đủ dài để hiển thị đẹp trên trang kết quả tìm kiếm của Google dành cho người dùng.';

function pageRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p-good',
    slug: 'good-page',
    title: 'Trang tốt',
    seoTitle: 'Tiêu đề SEO tốt cho trang',
    seoDescription: DESCRIPTION_OK,
    blocks: [
      { type: 'hero', title: 'Hero', description: 'Mô tả hero', image: '/assets/hero.webp' },
      { type: 'rich-text', text: LONG_TEXT },
      { type: 'faq', items: [{ question: 'Hỏi?', answer: 'Đáp án chi tiết.' }] },
    ],
    publishedAt: new Date('2026-02-01T00:00:00.000Z'),
    updatedAt: new Date('2026-02-02T00:00:00.000Z'),
    publishedVersion: 1,
    ...overrides,
  };
}

function vehicleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'v-good',
    slug: 'lv-5-suv',
    name: 'Lạc Việt LV-5 SUV',
    heroImage: '/assets/hero.webp',
    cardImage: null,
    gallery: [],
    specGroups: [{ title: 'Thông số', rows: [] }],
    trims: [{ id: 't1', basePriceVnd: 900_000_000n, rangeKm: 500 }],
    ...overrides,
  };
}

function makePrisma(pages: unknown[] = [], vehicles: unknown[] = []) {
  // The audit joins each published page to the revision that is actually live.
  const revisions = (pages as Array<Record<string, unknown>>).map((page) => ({
    pageId: page.id,
    title: page.title,
    blocks: page.blocks,
    seoTitle: (page.seoTitle as string | null) ?? null,
    seoDescription: (page.seoDescription as string | null) ?? null,
  }));
  return {
    cmsPage: { findMany: jest.fn().mockResolvedValue(pages) },
    cmsRevision: { findMany: jest.fn().mockResolvedValue(revisions) },
    vehicleModel: { findMany: jest.fn().mockResolvedValue(vehicles) },
  } as unknown as PrismaService;
}

describe('SeoService.audit', () => {
  it('scores published CMS pages and catalog vehicles with deterministic issue codes', async () => {
    const pages = [
      pageRow(),
      pageRow({
        id: 'p-bad',
        slug: 'Bad Slug!',
        title: 'Trang lỗi',
        seoTitle: null,
        seoDescription: null,
        blocks: [{ type: 'hero', description: 'Quá ngắn', image: '' }],
        publishedAt: null,
      }),
      pageRow({
        id: 'p-long',
        slug: 'long-page',
        title: 'Trang tiêu đề dài',
        seoTitle: 'T'.repeat(70),
        seoDescription: 'Ngắn',
        blocks: [
          { type: 'hero', title: 'Hero', description: 'Mô tả hero', image: '/assets/hero.webp' },
          { type: 'rich-text', text: LONG_TEXT },
        ],
      }),
    ];
    const vehicles = [
      vehicleRow(),
      vehicleRow({
        id: 'v-bad',
        slug: 'lv-bad',
        name: 'Xe lỗi',
        heroImage: null,
        cardImage: null,
        gallery: [],
        specGroups: [],
        trims: [{ id: 't2', basePriceVnd: 0n, rangeKm: 0 }],
      }),
    ];
    const service = new SeoService(makePrisma(pages, vehicles));
    const result = await service.audit();

    expect(result.content.publishedPages).toBe(3);
    expect(result.content.pagesWithIssues).toBe(2);
    expect(result.content.withSeoTitle).toBe(2);
    expect(result.content.withSeoDescription).toBe(2);
    expect(result.content.withSocialImage).toBe(2);
    expect(result.content.withFaq).toBe(1);
    expect(result.catalog.publishedVehicles).toBe(2);
    expect(result.catalog.vehiclesWithIssues).toBe(1);
    expect(result.catalog.totalTrims).toBe(2);

    const good = result.pages.find((page) => page.slug === 'good-page');
    expect(good?.issues).toEqual([]);
    expect(good?.score).toBe(100);
    expect(good?.adminHref).toBe('/admin/cms/p-good');

    const bad = result.pages.find((page) => page.slug === 'Bad Slug!');
    expect(bad?.issues.map((issue) => issue.code).sort()).toEqual([
      'INVALID_SLUG',
      'MISSING_PUBLISHED_AT',
      'MISSING_SEO_DESCRIPTION',
      'MISSING_SEO_TITLE',
      'MISSING_SOCIAL_IMAGE',
      'SHORT_CONTENT',
    ]);
    expect(bad?.issues[0]?.severity).toBe('critical');
    expect(bad?.score).toBe(32);

    const long = result.pages.find((page) => page.slug === 'long-page');
    expect(long?.issues.map((issue) => issue.code).sort()).toEqual(['SEO_DESCRIPTION_LENGTH', 'SEO_TITLE_TOO_LONG']);
    expect(long?.score).toBe(80);

    const goodVehicle = result.vehicles.find((vehicle) => vehicle.slug === 'lv-5-suv');
    expect(goodVehicle?.issues).toEqual([]);
    expect(goodVehicle?.score).toBe(100);

    const badVehicle = result.vehicles.find((vehicle) => vehicle.slug === 'lv-bad');
    expect(badVehicle?.issues.map((issue) => issue.code).sort()).toEqual([
      'VEHICLE_NO_IMAGE',
      'VEHICLE_NO_SPECS',
      'VEHICLE_TRIM_INCOMPLETE',
    ]);
    expect(badVehicle?.issues[0]?.severity).toBe('critical');
    expect(badVehicle?.score).toBe(55);

    // Overall score averages enEntity scores: (100 + 32 + 80 + 100 + 55) / 5 = 73.4 -> 73.
    expect(result.score).toBe(73);
    expect(result.issueCounts.critical).toBe(2);
    expect(result.issueCounts.total).toBe(result.issueCounts.critical + result.issueCounts.warning + result.issueCounts.info);
    expect(result.issueCounts.total).toBeGreaterThan(0);
  });

  it('audits the published revision in the database, not the newer draft working copy', async () => {
    // The working copy is a short, SEO-empty draft; the live revision is complete.
    const page = pageRow({
      id: 'p-live',
      title: 'Bản nháp mới chưa xuất bản',
      seoTitle: null,
      seoDescription: null,
      blocks: [{ type: 'hero', description: 'ngắn', image: '' }],
      publishedVersion: 2,
    });
    const liveRevision = {
      pageId: 'p-live',
      title: 'Trang tốt',
      seoTitle: 'Tiêu đề SEO tốt cho trang',
      seoDescription: DESCRIPTION_OK,
      blocks: pageRow().blocks,
    };
    const prisma = {
      cmsPage: { findMany: jest.fn().mockResolvedValue([page]) },
      cmsRevision: { findMany: jest.fn().mockResolvedValue([liveRevision]) },
      vehicleModel: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new SeoService(prisma);
    const result = await service.audit();

    expect(prisma.cmsRevision.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ pageId: 'p-live', version: 2 }] },
      }),
    );
    expect(result.pages[0]?.title).toBe('Trang tốt');
    expect(result.pages[0]?.score).toBe(100);
    expect(result.pages[0]?.issues).toEqual([]);
  });

  it('flags duplicate SEO titles and descriptions across published CMS pages', async () => {
    const duplicate = pageRow({
      id: 'p-dup-1',
      slug: 'dup-1',
      title: 'Trang 1',
      seoTitle: 'Tiêu đề trùng nhau',
    });
    const duplicate2 = pageRow({
      id: 'p-dup-2',
      slug: 'dup-2',
      title: 'Trang 2',
      seoTitle: 'Tiêu đề trùng nhau',
    });
    const service = new SeoService(makePrisma([duplicate, duplicate2], []));
    const result = await service.audit();
    for (const page of result.pages) {
      expect(page.issues.map((issue) => issue.code)).toEqual(
        expect.arrayContaining(['DUPLICATE_SEO_TITLE', 'DUPLICATE_SEO_DESCRIPTION']),
      );
    }
  });

  it('flags a published vehicle with no trims as critical', async () => {
    const service = new SeoService(makePrisma([], [vehicleRow({ trims: [] })]));
    const result = await service.audit();
    expect(result.vehicles[0]?.issues.map((issue) => issue.code)).toContain('VEHICLE_NO_TRIMS');
    expect(result.vehicles[0]?.score).toBe(75);
  });

  it('returns zeroed scores and empty lists when nothing is published', async () => {
    const service = new SeoService(makePrisma([], []));
    const result = await service.audit();
    expect(result.score).toBe(0);
    expect(result.content.score).toBe(0);
    expect(result.catalog.score).toBe(0);
    expect(result.pages).toEqual([]);
    expect(result.vehicles).toEqual([]);
    expect(result.issueCounts).toEqual({ critical: 0, warning: 0, info: 0, total: 0 });
  });

  it('queries only published CMS pages and published vehicle models with bounded reads', async () => {
    const prisma = makePrisma([], []);
    const service = new SeoService(prisma);
    await service.audit();
    expect(prisma.cmsPage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED', publishedVersion: { not: null } },
        take: 500,
      }),
    );
    expect(prisma.vehicleModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED' },
        take: 200,
      }),
    );
  });
});

describe('SeoController', () => {
  const admin = { sub: 'admin-1', email: 'admin@example.test', role: 'ADMIN' };
  const customer = { sub: 'c1', email: 'c@example.test', role: 'CUSTOMER' };
  const manager = { sub: 'm1', email: 'm@example.test', role: 'DEALER_MANAGER' };

  it('is admin-only and rejects other roles before calling the service', () => {
    const seo = { audit: jest.fn() };
    const controller = new SeoController(seo as never);
    expect(() => controller.audit(customer)).toThrow(ForbiddenException);
    expect(() => controller.audit(manager)).toThrow(ForbiddenException);
    expect(seo.audit).not.toHaveBeenCalled();
  });

  it('forwards the audit request for ADMIN', async () => {
    const seo = { audit: jest.fn().mockResolvedValue({ score: 90 }) };
    const controller = new SeoController(seo as never);
    await expect(controller.audit(admin)).resolves.toEqual({ score: 90 });
    expect(seo.audit).toHaveBeenCalledTimes(1);
  });
});
