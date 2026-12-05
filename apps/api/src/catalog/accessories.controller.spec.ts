import { PrismaService } from '../prisma/prisma.service';
import { AccessoriesController } from './accessories.controller';
import { serializeAccessoryCatalog } from './accessory-catalog';

describe('AccessoriesController', () => {
  const findMany = jest.fn();
  const prisma = { vehicleModel: { findMany } } as unknown as PrismaService;
  const controller = new AccessoriesController(prisma);

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
  });

  it('queries only PUBLISHED models and ACCESSORY trim options in one catalog aggregate', async () => {
    await controller.list();

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        status: 'PUBLISHED',
        trims: {
          some: {
            options: {
              some: { category: 'ACCESSORY' },
            },
          },
        },
      },
      orderBy: [{ name: 'asc' }, { slug: 'asc' }],
    }));

    const args = findMany.mock.calls[0]?.[0] as {
      select: {
        trims: {
          select: {
            options: {
              where: { category: string };
              select: Record<string, true>;
            };
          };
        };
      };
    };
    const optionsQuery = args.select.trims.select.options;
    expect(optionsQuery.where).toEqual({ category: 'ACCESSORY' });
    expect(optionsQuery.select).toEqual({
      id: true,
      name: true,
      description: true,
      imageUrl: true,
      priceVnd: true,
      category: true,
    });
  });

  it('groups accessories by compatible model and trim with decimal-string money', async () => {
    findMany.mockResolvedValue([
      {
        slug: 'lv-5-suv',
        name: 'LV-5 SUV',
        trims: [
          {
            id: 'trim-plus',
            name: 'Plus',
            options: [
              {
                id: 'opt-roof-rack',
                name: 'Giá nóc thể thao chính hãng',
                description: 'Thanh giá nóc ngang theo điểm bắt chuẩn của LV-5 SUV.',
                imageUrl: null,
                priceVnd: 7_500_000n,
                category: 'ACCESSORY',
              },
            ],
          },
        ],
      },
    ]);

    const response = await controller.list();

    expect(response.data).toEqual([
      {
        model: { slug: 'lv-5-suv', name: 'LV-5 SUV' },
        trims: [
          {
            id: 'trim-plus',
            name: 'Plus',
            accessories: [
              {
                id: 'opt-roof-rack',
                name: 'Giá nóc thể thao chính hãng',
                description: 'Thanh giá nóc ngang theo điểm bắt chuẩn của LV-5 SUV.',
                imageUrl: null,
                priceVnd: '7500000',
              },
            ],
          },
        ],
      },
    ]);
    expect(typeof response.data[0]?.trims[0]?.accessories[0]?.priceVnd).toBe('string');
  });

  it('drops insurance rows and empty groups defensively without inventing pricing fields', () => {
    const payload = serializeAccessoryCatalog([
      {
        slug: 'lv-urban-c5',
        name: 'LV-Urban C5',
        trims: [
          {
            id: 'trim-1',
            name: 'Thuê pin',
            options: [
              {
                id: 'ins-1',
                name: 'Bảo hiểm toàn diện',
                description: null,
                imageUrl: null,
                priceVnd: 10_000_000n,
                category: 'INSURANCE',
              },
            ],
          },
          {
            id: 'trim-2',
            name: 'Kèm pin',
            options: [
              {
                id: 'opt-1',
                name: 'Thảm sàn cao su nguyên khối',
                description: null,
                imageUrl: '/assets/accessories/floor-mat.webp',
                priceVnd: 2_400_000n,
                category: 'ACCESSORY',
              },
            ],
          },
        ],
      },
      { slug: 'empty-model', name: 'Empty Model', trims: [] },
    ]);

    expect(payload).toHaveLength(1);
    expect(payload[0]?.trims).toHaveLength(1);
    expect(payload[0]?.trims[0]?.id).toBe('trim-2');
    const item = payload[0]?.trims[0]?.accessories[0];
    expect(item).toEqual({
      id: 'opt-1',
      name: 'Thảm sàn cao su nguyên khối',
      description: null,
      imageUrl: '/assets/accessories/floor-mat.webp',
      priceVnd: '2400000',
    });
    expect(Object.keys(item ?? {}).sort()).toEqual(['description', 'id', 'imageUrl', 'name', 'priceVnd']);
    expect(JSON.stringify(payload)).not.toMatch(/optionsTotalVnd|onRoadTotalVnd|discountVnd/);
  });
});
