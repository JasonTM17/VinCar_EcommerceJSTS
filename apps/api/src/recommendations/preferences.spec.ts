import {
  InvalidPreferenceExtractionError,
  NoRecognizedPreferencesError,
  extractPreferencesLocally,
  parseVehiclePreferences,
} from './preferences';

describe('parseVehiclePreferences', () => {
  const supported = { categories: ['SUV'], powertrains: ['Electric'] };

  it('accepts only recognized, bounded constraints', () => {
    expect(parseVehiclePreferences(
      '{"maxBudgetVnd":1200000000,"minRangeKm":400,"minSeats":5,"category":"SUV","powertrain":"Electric"}',
      supported,
    )).toEqual({
      maxBudgetVnd: 1_200_000_000,
      minRangeKm: 400,
      minSeats: 5,
      category: 'SUV',
      powertrain: 'Electric',
    });
  });

  it('accepts a single JSON code fence without allowing surrounding prose', () => {
    expect(parseVehiclePreferences('```json\n{"minSeats":7}\n```', supported)).toEqual({ minSeats: 7 });
    expect(() => parseVehiclePreferences('```json\n{"minSeats":7}\n```\ntrailing prose', supported))
      .toThrow(InvalidPreferenceExtractionError);
  });

  it.each([
    'not json',
    '[]',
    'null',
    '{"maxBudgetVnd":"1200000000"}',
    '{"maxBudgetVnd":1200000000.5}',
    '{"maxBudgetVnd":100000000001}',
    '{"minRangeKm":0}',
    '{"minSeats":21}',
    '{"category":"FLYING_CAR"}',
    '{"powertrain":null}',
    '{"maxBudgetVnd":1000000000,"vehicleName":"Invented Model"}',
    '{"maxBudgetVnd":1000000000,"price":"0 VND"}',
  ])('rejects malformed or unauthorized output: %s', (content) => {
    expect(() => parseVehiclePreferences(content, supported)).toThrow(InvalidPreferenceExtractionError);
  });

  it('rejects an empty extraction as an unrecognized need', () => {
    expect(() => parseVehiclePreferences('{}', supported)).toThrow(NoRecognizedPreferencesError);
  });
});

describe('extractPreferencesLocally', () => {
  const supported = {
    categories: ['SUV', 'Mini', 'Hatchback', 'Van'],
    powertrains: ['Electric'],
  };

  it.each([
    [
      'Gia đình tôi 6 người, thường đi du lịch, ngân sách khoảng 1,5 tỷ',
      { maxBudgetVnd: 1_500_000_000, minSeats: 6, minRangeKm: 350 },
    ],
    ['Xe cho công ty chở 7 người đi tiếp đối tác', { minSeats: 7 }],
    ['Chỗ ngồi cho 7 người', { minSeats: 7 }],
    ['Xe đô thị giá 300.000.000 đồng', { maxBudgetVnd: 300_000_000, category: 'Mini' }],
    ['Xe 1 tỷ 200 triệu', { maxBudgetVnd: 1_200_000_000 }],
    ['Xe 1 tỷ 5', { maxBudgetVnd: 1_500_000_000 }],
    ['SUV đi cao tốc thường xuyên, tầm 450 cây số', { minRangeKm: 450, category: 'SUV' }],
    ['Xe tầm 300-500km', { minRangeKm: 300 }],
    ['Xe điện diện tích 500m2', { powertrain: 'Electric' }],
  ])('extracts natural Vietnamese constraints: %s', (need, expected) => {
    expect(extractPreferencesLocally(need, supported)).toEqual(expected);
  });

  it.each([
    'Tôi cần xe trả góp 5 triệu mỗi tháng',
    'Tôi cần xe trả góp 5 triệu/tháng',
    'Tôi cần xe trả góp mỗi tháng 5 triệu',
    'Tôi cần xe trả góp 5 triệu đồng mỗi tháng',
    'Trả góp hàng tháng 5 triệu',
    'Tôi muốn mua xe trả góp, mỗi tháng góp 5 triệu',
    'Hàng tháng đóng 5 triệu',
    'Mỗi tháng trả 5 triệu',
    'Trả góp tháng 5 triệu',
    'Trả góp 5tr/thg',
    'Trả góp 5.000.000 đồng/tháng',
    'Mỗi tháng trả góp 5 triệu',
    'Hàng tháng em góp 5 triệu',
    '5 triệu mỗi tháng',
  ])('does not mistake monthly finance cash flow for purchase budget: %s', (need) => {
    expect(() => extractPreferencesLocally(need, supported)).toThrow(NoRecognizedPreferencesError);
  });

  it('masks installment amounts in either order without hiding real purchase budget or EV cues', () => {
    expect(extractPreferencesLocally('Xe điện trả góp 5 triệu đồng/tháng', supported)).toEqual({ powertrain: 'Electric' });
    expect(extractPreferencesLocally('Xe giá 1 tỷ, trả góp 5 triệu đồng/tháng', supported)).toEqual({ maxBudgetVnd: 1_000_000_000 });
    expect(extractPreferencesLocally('Mỗi tháng 5 triệu, giá xe 1 tỷ', supported)).toEqual({ maxBudgetVnd: 1_000_000_000 });
    expect(extractPreferencesLocally('Xe SUV, mỗi tháng góp 5 triệu', supported)).toEqual({ category: 'SUV' });
    expect(extractPreferencesLocally('Xe 7 chỗ, hàng tháng đóng 5 triệu', supported)).toEqual({ minSeats: 7 });
  });

  it('keeps genuine purchase budgets and bare range values outside installment masks', () => {
    expect(extractPreferencesLocally('Xe giá 1 tỷ mỗi tháng đi 500 km', supported)).toEqual({
      maxBudgetVnd: 1_000_000_000,
      minRangeKm: 500,
    });
    expect(extractPreferencesLocally('Xe giá 500 triệu mỗi tháng đi làm', supported)).toEqual({ maxBudgetVnd: 500_000_000 });
    expect(extractPreferencesLocally('Mỗi tháng đi 500 km', supported)).toEqual({ minRangeKm: 500 });
    expect(extractPreferencesLocally('Trả góp xe giá 1 tỷ mỗi tháng đi 500 km', supported)).toEqual({
      maxBudgetVnd: 1_000_000_000,
      minRangeKm: 500,
    });
  });

  it('does not invert floor-only budgets or ceiling-only ranges', () => {
    expect(extractPreferencesLocally('SUV từ 800 triệu trở lên', supported)).toEqual({ category: 'SUV' });
    expect(extractPreferencesLocally('SUV chạy dưới 400km', supported)).toEqual({ category: 'SUV' });
  });

  it('does not read area as electric powertrain', () => {
    expect(() => extractPreferencesLocally('Diện tích 500m2', supported)).toThrow(NoRecognizedPreferencesError);
  });
});
