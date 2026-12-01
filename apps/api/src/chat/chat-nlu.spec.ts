import { analyzeMessage, matchModels, parseBudget, parseMaxRangeKm, parseRangeKm, parseSeats, stripControlCharacters, type CatalogVehicle } from './chat-nlu';

const catalog: CatalogVehicle[] = [
  {
    id: 'model-vf3',
    name: 'VF 3',
    slug: 'vf-3',
    category: 'Mini SUV',
    seats: 4,
    powertrain: 'Electric',
    brand: { name: 'Lạc Việt EV' },
    trims: [{ name: 'Eco', basePriceVnd: 240_000_000n, rangeKm: 210 }],
  },
  {
    id: 'model-vf5',
    name: 'VF 5 Plus',
    slug: 'vf-5-plus',
    category: 'A-SUV',
    seats: 5,
    powertrain: 'Electric',
    brand: { name: 'Lạc Việt EV' },
    trims: [{ name: 'Plus', basePriceVnd: 468_000_000n, rangeKm: 326 }],
  },
  {
    id: 'model-vf9',
    name: 'VF 9',
    slug: 'vf-9',
    category: 'E-SUV',
    seats: 7,
    powertrain: 'Electric',
    brand: { name: 'Lạc Việt EV' },
    trims: [{ name: 'Eco', basePriceVnd: 1_566_000_000n, rangeKm: 626 }],
  },
];

describe('chat NLU', () => {
  it('parses Vietnamese budget units without floating point output', () => {
    expect(parseBudget('Tôi cần xe dưới 1,2 tỷ')).toEqual({ maxVnd: 1_200_000_000n });
    expect(parseBudget('khoảng 700 triệu')).toEqual({ maxVnd: 700_000_000n });
    expect(parseBudget('tren 2 ty')).toEqual({ minVnd: 2_000_000_000n });
    expect(parseBudget('1.000.000.000')).toEqual({ maxVnd: 1_000_000_000n });
    expect(parseBudget('xe từ 500 triệu đến 1 tỷ')).toEqual({ minVnd: 500_000_000n, maxVnd: 1_000_000_000n });
    expect(parseBudget('trên 2 tỷ và dưới 5 tỷ')).toEqual({ minVnd: 2_000_000_000n, maxVnd: 5_000_000_000n });
    // Keyword-adjacent pairing: word order and mixed units must not invert or drop bounds.
    expect(parseBudget('dưới 5 tỷ và trên 2 tỷ')).toEqual({ minVnd: 2_000_000_000n, maxVnd: 5_000_000_000n });
    expect(parseBudget('1 tỷ đến 2 tỷ')).toEqual({ minVnd: 1_000_000_000n, maxVnd: 2_000_000_000n });
    expect(parseBudget('giá 2 tỷ trong khoảng từ 1 tỷ đến 1,5 tỷ')).toEqual({ minVnd: 1_000_000_000n, maxVnd: 1_500_000_000n });
    expect(parseBudget('từ 500 triệu đến 1000000000')).toEqual({ minVnd: 500_000_000n, maxVnd: 1_000_000_000n });
    expect(parseBudget('từ 500.000.000 đến 1 tỷ')).toEqual({ minVnd: 500_000_000n, maxVnd: 1_000_000_000n });
  });

  it('parses bounded seating and range requirements', () => {
    expect(parseSeats('xe 7 cho cho gia dinh')).toBe(7);
    expect(parseSeats('xe 99 cho')).toBeUndefined();
    expect(parseRangeKm('tam xa 500km')).toBe(500);
    expect(parseRangeKm('9000km')).toBeUndefined();
    // Direction matters: "dưới 400km" is a ceiling, never a minimum.
    expect(parseMaxRangeKm('xe chay duoi 400km')).toBe(400);
    expect(parseRangeKm('xe chay duoi 400km')).toBeUndefined();
    expect(parseMaxRangeKm('tam xa 500km')).toBeUndefined();
    const understanding = analyzeMessage('xe chạy dưới 400km', catalog);
    expect(understanding.maxRangeKm).toBe(400);
    expect(understanding.minRangeKm).toBeUndefined();
    // The direction word must sit right before the km figure.
    expect(parseRangeKm('xe dưới 1 tỷ chạy trên 400km')).toBe(400);
    expect(parseMaxRangeKm('xe dưới 1 tỷ chạy trên 400km')).toBeUndefined();
    expect(parseRangeKm('xe chạy được 600km giá dưới 1 tỷ')).toBe(600);
    expect(parseMaxRangeKm('xe chạy được 600km giá dưới 1 tỷ')).toBeUndefined();
    expect(parseMaxRangeKm('chay den 400km')).toBe(400);
    const ranged = analyzeMessage('từ 300km đến dưới 400km', catalog);
    expect(ranged.minRangeKm).toBe(300);
    expect(ranged.maxRangeKm).toBe(400);
  });

  it('matches longest model names before their prefixes', () => {
    const matches = matchModels('So sánh VF 5 Plus với VF 3', catalog);
    expect(matches.map((vehicle) => vehicle.slug)).toEqual(['vf-5-plus', 'vf-3']);
  });

  it('matches both Lạc Việt display names and canonical slugs without duplicates', () => {
    const lacVietCatalog: CatalogVehicle[] = [
      {
        id: 'model-vf7',
        name: 'LV-Sport GT',
        slug: 'vf-7',
        category: 'Coupe',
        seats: 2,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Plus AWD', basePriceVnd: 999_000_000n, rangeKm: 540 }],
      },
      {
        id: 'model-vf5',
        name: 'LV-Urban C5',
        slug: 'vf-5-plus',
        category: 'Sedan',
        seats: 5,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Kèm pin', basePriceVnd: 548_000_000n, rangeKm: 410 }],
      },
    ];
    expect(matchModels('VF 7 và LV-Urban C5 giá sao?', lacVietCatalog).map((v) => v.slug)).toEqual(['vf-7', 'vf-5-plus']);
    expect(matchModels('LV-Sport GT vf-7', lacVietCatalog)).toHaveLength(1);
  });

  it('recognizes comparison and budget intent deterministically', () => {
    expect(analyzeMessage('So sánh VF 5 Plus và VF 9', catalog).intent).toBe('COMPARISON');
    expect(analyzeMessage('Tư vấn xe dưới 700 triệu', catalog)).toMatchObject({ intent: 'PRICE', maxBudgetVnd: 700_000_000n });
    expect(analyzeMessage('Xe 7 chỗ nào phù hợp?', catalog).intent).toBe('SEATING');
  });

  it('removes control characters instead of treating them as content', () => {
    expect(stripControlCharacters('xin\u0000 chao\u200b')).toBe('xin  chao ');
  });
});
