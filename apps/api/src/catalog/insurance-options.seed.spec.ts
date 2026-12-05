// prisma/seed helpers live outside the API runtime root, so the spec loads the
// module explicitly instead of making production code import the seed layer.
const {
  insuranceOptionId,
  insuranceOptionsForTrim,
  upsertInsuranceOptions,
} = jest.requireActual('../../prisma/insurance-options') as {
  insuranceOptionId: (trimId: string, code: string) => string;
  insuranceOptionsForTrim: (basePriceVnd: bigint) => readonly { code: string; name: string; priceVnd: bigint }[];
  upsertInsuranceOptions: (prisma: unknown, trim: { id: string; basePriceVnd: bigint }) => Promise<void>;
};

describe('insurance option seed definitions', () => {
  it('defines exactly two Vietnamese EV insurance packages with exact percentage pricing', () => {
    const options = insuranceOptionsForTrim(850_000_000n);

    expect(options).toHaveLength(2);
    expect(options.map((option) => option.name)).toEqual(['Bảo hiểm thân xe cơ bản', 'Bảo hiểm toàn diện']);
    // 1.50% and 2.10% of 850,000,000 VND, computed in integer VND.
    expect(options.map((option) => option.priceVnd)).toEqual([12_750_000n, 17_850_000n]);
    for (const option of options) {
      expect(typeof option.priceVnd).toBe('bigint');
      expect(option.name).toMatch(/[ăâđêôơưáàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/);
    }
  });

  it('rounds a fractional half đồng upward using integer arithmetic only', () => {
    // 100 * 1.5% = 1.5 VND exactly; the seed rounds half up to 2 without a float.
    expect(insuranceOptionsForTrim(100n)[0]?.priceVnd).toBe(2n);
  });

  it('upserts both options under deterministic BAOHIEM keys with INSURANCE category and repairable prices', async () => {
    const upsert = jest.fn().mockResolvedValue({});
    const prisma = { trimOption: { upsert } };

    await upsertInsuranceOptions(prisma, { id: 'trim-1', basePriceVnd: 850_000_000n });

    expect(upsert).toHaveBeenCalledTimes(2);
    const [basic, comprehensive] = upsert.mock.calls.map(([input]) => input as {
      where: { id: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    });
    expect(basic.where).toEqual({ id: 'trim-1-BAOHIEM-THANXE-CB' });
    expect(comprehensive.where).toEqual({ id: 'trim-1-BAOHIEM-TOANDIEN' });
    expect(insuranceOptionId('trim-1', 'BAOHIEM-THANXE-CB')).toBe(basic.where.id);

    for (const call of [basic, comprehensive]) {
      expect(call.update.category).toBe('INSURANCE');
      expect(call.create.category).toBe('INSURANCE');
      expect(call.create.trimId).toBe('trim-1');
      expect(typeof call.create.priceVnd).toBe('bigint');
      // The update clause mirrors the create payload, so every reseed repairs
      // the demo baseline exactly like the THUEPIN-* battery-plan upserts.
      expect(call.update.name).toBe(call.create.name);
      expect(call.update.priceVnd).toBe(call.create.priceVnd);
    }
    expect(basic.create.priceVnd).toBe(12_750_000n);
    expect(comprehensive.create.priceVnd).toBe(17_850_000n);
  });
});
