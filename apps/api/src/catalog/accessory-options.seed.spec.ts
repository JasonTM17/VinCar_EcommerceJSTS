// prisma/seed helpers live outside the API runtime root, so the spec loads the
// module explicitly instead of making production code import the seed layer.
const {
  ACCESSORY_SEEDS_BY_MODEL_AND_TRIM,
  accessoryOptionId,
  accessorySeedsForTrim,
  upsertAccessoryOptions,
} = jest.requireActual('../../prisma/accessory-options') as {
  ACCESSORY_SEEDS_BY_MODEL_AND_TRIM: Record<string, readonly {
    code: string;
    name: string;
    priceVnd: bigint;
    description: string;
    imageUrl?: string | null;
  }[]>;
  accessoryOptionId: (trimId: string, code: string) => string;
  accessorySeedsForTrim: (modelSlug: string, trimName: string) => readonly {
    code: string;
    name: string;
    priceVnd: bigint;
    description: string;
    imageUrl?: string | null;
  }[];
  upsertAccessoryOptions: (
    prisma: unknown,
    trim: { id: string },
    options: readonly {
      code: string;
      name: string;
      priceVnd: bigint;
      description: string;
      imageUrl?: string | null;
    }[],
  ) => Promise<void>;
};

describe('accessory option seed definitions', () => {
  it('defines six realistic Vietnamese accessories across representative trims', () => {
    const entries = Object.entries(ACCESSORY_SEEDS_BY_MODEL_AND_TRIM);
    const options = entries.flatMap(([, seeds]) => seeds);

    expect(entries).toHaveLength(6);
    expect(options).toHaveLength(6);
    expect(new Set(entries.map(([key]) => key.split(':')[0])).size).toBeGreaterThanOrEqual(5);
    expect(options.map((option) => option.name)).toEqual(expect.arrayContaining([
      'Áo trùm xe chống nắng mưa',
      'Bộ sạc treo tường 7.4kW chính hãng',
      'Thảm sàn cao su nguyên khối',
      'Giá nóc thể thao chính hãng',
    ]));
    for (const option of options) {
      expect(typeof option.priceVnd).toBe('bigint');
      expect(option.description.length).toBeGreaterThan(20);
      expect(`${option.name} ${option.description}`).toMatch(/[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/);
    }
  });

  it('looks up accessories by the exact trim compatibility key without a join table', () => {
    const seeds = accessorySeedsForTrim('lv-5-suv', 'Plus');

    expect(seeds).toHaveLength(1);
    expect(seeds[0]?.code).toBe('PHUKIEN-GIA-NOC');
    expect(accessorySeedsForTrim('lv-5-suv', 'Eco')).toEqual([]);
  });

  it('upserts deterministic PHUKIEN rows as ACCESSORY and repairs copy and price on reseed', async () => {
    const upsert = jest.fn().mockResolvedValue({});
    const prisma = { trimOption: { upsert } };
    const [seed] = accessorySeedsForTrim('lv-urban-c5', 'Kèm pin');

    await upsertAccessoryOptions(prisma, { id: 'trim-1' }, [seed!]);

    expect(upsert).toHaveBeenCalledTimes(1);
    const input = upsert.mock.calls[0]?.[0] as {
      where: { id: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    };
    expect(input.where).toEqual({ id: 'trim-1-PHUKIEN-THAM-SAN-CAOSU' });
    expect(accessoryOptionId('trim-1', 'PHUKIEN-THAM-SAN-CAOSU')).toBe(input.where.id);
    expect(input.create).toEqual(expect.objectContaining({
      id: input.where.id,
      trimId: 'trim-1',
      name: seed?.name,
      priceVnd: 2_400_000n,
      description: seed?.description,
      imageUrl: null,
      category: 'ACCESSORY',
    }));
    expect(input.update.name).toBe(input.create.name);
    expect(input.update.priceVnd).toBe(input.create.priceVnd);
    expect(input.update.description).toBe(input.create.description);
    expect(input.update.category).toBe('ACCESSORY');
  });
});
