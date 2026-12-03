import { NotFoundException } from '@nestjs/common';
import { ShortlistService } from './shortlist.service';
import { selectRelatedVehicles, type RelatedCandidate } from './related-vehicles';

type StoredVehicle = {
  id: string;
  slug: string;
  name: string;
  status: string;
  trims: Array<{ basePriceVnd: bigint }>;
};

function memoryPrisma(vehicles: StoredVehicle[]) {
  const bySlug = new Map(vehicles.map((vehicle) => [vehicle.slug, vehicle]));
  const byId = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const saves: Array<{ id: string; userId: string; modelId: string; createdAt: Date }> = [];
  let nextId = 1;
  return {
    saves,
    prisma: {
      vehicleModel: {
        findUnique: async ({ where }: { where: { slug: string } }) => {
          const vehicle = bySlug.get(where.slug);
          return vehicle ? { id: vehicle.id, status: vehicle.status } : null;
        },
      },
      savedVehicle: {
        upsert: async ({
          where,
          create,
        }: {
          where: { userId_modelId: { userId: string; modelId: string } };
          create: { userId: string; modelId: string };
          update: Record<string, never>;
        }) => {
          const key = where.userId_modelId;
          const existing = saves.find((row) => row.userId === key.userId && row.modelId === key.modelId);
          if (existing) return existing;
          const created = { id: `save-${nextId++}`, userId: create.userId, modelId: create.modelId, createdAt: new Date() };
          saves.push(created);
          return created;
        },
        findMany: async ({ where }: { where: { userId: string; model: { status: string } } }) =>
          saves
            .filter((row) => row.userId === where.userId)
            .map((row) => ({ ...row, model: byId.get(row.modelId)! }))
            .filter((row) => row.model.status === where.model.status),
        findFirst: async ({ where }: { where: { userId: string; model: { slug: string } } }) => {
          const vehicle = bySlug.get(where.model.slug);
          if (!vehicle) return null;
          return saves.find((row) => row.userId === where.userId && row.modelId === vehicle.id) ?? null;
        },
        delete: async ({ where }: { where: { id: string } }) => {
          const index = saves.findIndex((row) => row.id === where.id);
          if (index >= 0) saves.splice(index, 1);
        },
      },
    },
  };
}

describe('catalog shortlist and related vehicles', () => {
  const published = {
    id: 'sedan',
    slug: 'lv-sedan-s3',
    name: 'LV-Sedan S3',
    status: 'PUBLISHED',
    trims: [{ basePriceVnd: 536000000n }, { basePriceVnd: 479000000n }],
  };

  it('keeps one save, hides it from another account, and rejects an unpublished vehicle', async () => {
    const { prisma, saves } = memoryPrisma([
      published,
      { id: 'draft', slug: 'secret-draft', name: 'Nháp', status: 'DRAFT', trims: [{ basePriceVnd: 100n }] },
    ]);
    const service = new ShortlistService(prisma as never);

    await service.save('user-a', published.slug);
    await service.save('user-a', published.slug);
    const own = await service.list('user-a');
    expect(saves).toHaveLength(1);
    expect(own).toEqual([{ slug: published.slug, name: published.name, priceVnd: '479000000' }]);
    expect(own[0].priceVnd).toMatch(/^\d+$/);

    await expect(service.list('user-b')).resolves.toEqual([]);
    await expect(service.remove('user-b', published.slug)).rejects.toBeInstanceOf(NotFoundException);
    expect(saves).toHaveLength(1);
    await expect(service.list('user-a')).resolves.toHaveLength(1);

    await expect(service.save('user-a', 'missing-car')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.save('user-a', 'secret-draft')).rejects.toBeInstanceOf(NotFoundException);
    expect(saves).toHaveLength(1);
  });

  it('picks at most four nearer published vehicles in the same group and skips the source', () => {
    const rows: RelatedCandidate[] = [
      { slug: 'source', name: 'Nguồn', status: 'PUBLISHED', category: 'Sedan', segment: 'pho-thong', lowestPriceVnd: 500000000n },
      { slug: 'near', name: 'Gần', status: 'PUBLISHED', category: 'Sedan', segment: 'gia-dinh', lowestPriceVnd: 510000000n },
      { slug: 'far-same', name: 'Xa cùng loại', status: 'PUBLISHED', category: 'SUV', segment: 'pho-thong', lowestPriceVnd: 900000000n },
      { slug: 'other', name: 'Khác', status: 'PUBLISHED', category: 'SUV', segment: 'hieu-nang', lowestPriceVnd: 505000000n },
      { slug: 'draft', name: 'Nháp', status: 'DRAFT', category: 'Sedan', segment: 'pho-thong', lowestPriceVnd: 501000000n },
      { slug: 'fifth-a', name: 'A', status: 'PUBLISHED', category: 'Sedan', segment: null, lowestPriceVnd: '520000000' },
      { slug: 'fifth-b', name: 'B', status: 'PUBLISHED', category: 'Sedan', segment: null, lowestPriceVnd: 530000000n },
      { slug: 'fifth-c', name: 'C', status: 'PUBLISHED', category: 'Sedan', segment: null, lowestPriceVnd: 540000000n },
      { slug: 'fraction', name: 'Lẻ', status: 'PUBLISHED', category: 'Sedan', segment: 'pho-thong', lowestPriceVnd: '500000000.5' },
    ];

    const related = selectRelatedVehicles('source', rows);

    expect(related.map((item) => item.slug)).toEqual(['near', 'fifth-a', 'fifth-b', 'fifth-c']);
    expect(related.some((item) => item.slug === 'source' || item.slug === 'draft' || item.slug === 'fraction')).toBe(false);
    expect(related).toHaveLength(4);
    expect(related.every((item) => /^\d+$/.test(item.priceVnd))).toBe(true);
    expect(related[0].priceVnd).toBe('510000000');
  });

  it('returns an empty list when the published catalog has only the source vehicle', () => {
    const related = selectRelatedVehicles('only', [
      { slug: 'only', name: 'Một mình', status: 'PUBLISHED', category: 'Sedan', segment: null, lowestPriceVnd: 100n },
      { slug: 'hidden', name: 'Ẩn', status: 'DRAFT', category: 'Sedan', segment: null, lowestPriceVnd: 100n },
    ]);
    expect(related).toEqual([]);
  });
});
