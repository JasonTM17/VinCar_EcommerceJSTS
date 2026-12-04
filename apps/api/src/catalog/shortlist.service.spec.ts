import { PrismaService } from '../prisma/prisma.service';
import { ShortlistService } from './shortlist.service';

describe('ShortlistService', () => {
  const findMany = jest.fn();
  const prisma = { savedVehicle: { findMany } } as unknown as PrismaService;
  const service = new ShortlistService(prisma);

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
  });

  it('bounds the saved-vehicle list with a numeric take, newest first', async () => {
    await service.list('user-1');

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 100,
      orderBy: { createdAt: 'desc' },
    }));
  });

  it('only reads published vehicles owned by the customer', async () => {
    await service.list('user-1');

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', model: { status: 'PUBLISHED' } },
    }));
  });

  it('maps rows to the lowest trim price and drops models without priced trims', async () => {
    findMany.mockResolvedValue([
      { model: { slug: 'lv-sedan-s3', name: 'LV-Sedan S3', trims: [{ basePriceVnd: 529000000n }, { basePriceVnd: 479000000n }] } },
      { model: { slug: 'lv-mini-m4', name: 'LV-Mini M4', trims: [] } },
    ]);

    const rows = await service.list('user-1');

    expect(rows).toEqual([{ slug: 'lv-sedan-s3', name: 'LV-Sedan S3', priceVnd: '479000000' }]);
  });
});
