import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogController } from './catalog.controller';
import { serializeVehicle } from './serialize-vehicle';

describe('CatalogController', () => {
  const findMany = jest.fn();
  const count = jest.fn();
  const prisma = { vehicleModel: { findMany, count } } as unknown as PrismaService;
  const controller = new CatalogController(prisma);

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
    count.mockReset().mockResolvedValue(0);
  });

  it.each([
    ['ordinary text', 'Nova', 'Nova'],
    ['percent wildcard', '%', '\\%'],
    ['underscore wildcard', '_', '\\_'],
    ['backslash escape', '\\', '\\\\'],
  ])('treats %s as literal search text', async (_case, query, expected) => {
    await controller.list(undefined, query);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        status: 'PUBLISHED',
        name: { contains: expected, mode: 'insensitive' },
      },
    }));
  });

  it('keeps category filtering and pagination metadata', async () => {
    count.mockResolvedValue(8);

    const response = await controller.list('SUV', undefined, '2', '3');

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { status: 'PUBLISHED', category: 'SUV' },
      skip: 3,
      take: 3,
    }));
    expect(count).toHaveBeenCalledWith({ where: { status: 'PUBLISHED', category: 'SUV' } });
    expect(response.meta).toEqual({ page: 2, limit: 3, total: 8, pages: 3 });
  });

  it.each([
    ['fractional values', '1.5', '1.5'],
    ['non-finite values', '1e309', '1e309'],
  ])('falls back to safe defaults for %s', async (_case, page, limit) => {
    await controller.list(undefined, undefined, page, limit);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 12 }));
  });

  it('does not send an unsafe offset to Prisma', async () => {
    const response = await controller.list(undefined, undefined, '9007199254740991', '50');

    expect(findMany).not.toHaveBeenCalled();
    expect(response.data).toEqual([]);
    expect(response.meta).toEqual({ page: Number.MAX_SAFE_INTEGER, limit: 50, total: 0, pages: 0 });
  });

  it('reads the public list with a numeric take and a deterministic ordering', async () => {
    await controller.list();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: expect.any(Number),
      orderBy: { createdAt: 'desc' },
    }));
  });

  it('clamps an oversized page size to the maximum', async () => {
    await controller.list(undefined, undefined, '1', '999999');

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 50 }));
  });

  it('bounds the related-vehicle candidate pool with a deterministic ordering', async () => {
    findMany.mockResolvedValue([
      { slug: 'lv-sedan-s3', name: 'LV-Sedan S3', status: 'PUBLISHED', category: 'Sedan', segment: null, trims: [{ basePriceVnd: 479000000n }] },
    ]);

    await controller.related('lv-sedan-s3');

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 100,
      orderBy: { createdAt: 'desc' },
    }));
  });

  it('serializes prices as integer VND strings and keeps gallery and spec groups', () => {
    const payload = serializeVehicle({
      id: 'm1',
      name: 'LV-Sedan S3',
      slug: 'lv-sedan-s3',
      status: 'PUBLISHED',
      brand: { id: 'brand-1', name: 'Lạc Việt EV', slug: 'lac-viet-ev' },
      gallery: [{ src: '/assets/cars/studio-4k/lv-sedan-s3-pearl.webp', label: 'Studio' }],
      specGroups: [{ title: 'Phiên bản', rows: [{ label: 'Standard', value: '430 km' }] }],
      trims: [
        {
          name: 'Standard',
          basePriceVnd: 479000000n,
          rangeKm: 430,
          batteryKwh: { toString: () => '60.00' },
          colors: [{ name: 'Đen', hex: '#111', surchargeVnd: 0n, imageUrl: '/assets/cars/catalog-32/lv-sedan-s3-black.webp' }],
          options: [{ name: 'Sạc', priceVnd: 9500000n, category: 'ACCESSORY', description: 'Sạc treo tường chính hãng.', imageUrl: null }],
        },
      ],
    });

    expect(payload.trims[0].basePriceVnd).toBe('479000000');
    expect(payload.trims[0].colors[0].surchargeVnd).toBe('0');
    expect(payload.trims[0].options[0].priceVnd).toBe('9500000');
    expect(payload.trims[0].options[0].category).toBe('ACCESSORY');
    expect(payload.trims[0].options[0].description).toBe('Sạc treo tường chính hãng.');
    expect(payload.trims[0].options[0].imageUrl).toBeNull();
    expect(payload.trims[0].colors[0].imageUrl).toBe('/assets/cars/catalog-32/lv-sedan-s3-black.webp');
    expect(payload.gallery).toEqual([{ src: '/assets/cars/studio-4k/lv-sedan-s3-pearl.webp', label: 'Studio' }]);
    expect(payload.specGroups[0].rows[0]).toEqual({ label: 'Standard', value: '430 km' });
    expect(payload.brand).toEqual({ name: 'Lạc Việt EV' });
    expect(JSON.stringify(payload)).not.toMatch(/479000000\.|9500000\./);
  });

  it('does not publish an unpublished model', async () => {
    const findUnique = jest.fn().mockResolvedValue({ slug: 'hidden', status: 'DRAFT', trims: [] });
    const draftController = new CatalogController({ vehicleModel: { findUnique } } as unknown as PrismaService);

    await expect(draftController.detail('hidden')).rejects.toBeInstanceOf(NotFoundException);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: 'hidden' } }));
  });
});
