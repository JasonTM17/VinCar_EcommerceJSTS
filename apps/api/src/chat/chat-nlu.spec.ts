import { analyzeMessage, matchModels, parseBudget, parseRangeKm, parseSeats, stripControlCharacters, type CatalogVehicle } from './chat-nlu';

const catalog: CatalogVehicle[] = [
  {
    id: 'model-vf3',
    name: 'VF 3',
    slug: 'vf-3',
    category: 'Mini SUV',
    seats: 4,
    powertrain: 'Electric',
    brand: { name: 'VinFast' },
    trims: [{ name: 'Eco', basePriceVnd: 240_000_000n, rangeKm: 210 }],
  },
  {
    id: 'model-vf5',
    name: 'VF 5 Plus',
    slug: 'vf-5-plus',
    category: 'A-SUV',
    seats: 5,
    powertrain: 'Electric',
    brand: { name: 'VinFast' },
    trims: [{ name: 'Plus', basePriceVnd: 468_000_000n, rangeKm: 326 }],
  },
  {
    id: 'model-vf9',
    name: 'VF 9',
    slug: 'vf-9',
    category: 'E-SUV',
    seats: 7,
    powertrain: 'Electric',
    brand: { name: 'VinFast' },
    trims: [{ name: 'Eco', basePriceVnd: 1_566_000_000n, rangeKm: 626 }],
  },
];

describe('chat NLU', () => {
  it('parses Vietnamese budget units without floating point output', () => {
    expect(parseBudget('Tôi cần xe dưới 1,2 tỷ')).toEqual({ maxVnd: 1_200_000_000n });
    expect(parseBudget('khoảng 700 triệu')).toEqual({ maxVnd: 700_000_000n });
    expect(parseBudget('tren 2 ty')).toEqual({ minVnd: 2_000_000_000n });
    expect(parseBudget('1.000.000.000')).toEqual({ maxVnd: 1_000_000_000n });
  });

  it('parses bounded seating and range requirements', () => {
    expect(parseSeats('xe 7 cho cho gia dinh')).toBe(7);
    expect(parseSeats('xe 99 cho')).toBeUndefined();
    expect(parseRangeKm('tam xa 500km')).toBe(500);
    expect(parseRangeKm('9000km')).toBeUndefined();
  });

  it('matches longest model names before their prefixes', () => {
    const matches = matchModels('So sánh VF 5 Plus với VF 3', catalog);
    expect(matches.map((vehicle) => vehicle.slug)).toEqual(['vf-5-plus', 'vf-3']);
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
