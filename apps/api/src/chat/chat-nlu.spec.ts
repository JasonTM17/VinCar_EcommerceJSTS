import { analyzeMessage, matchModels, normalizeText, parseBudget, parseMaxRangeKm, parseRangeKm, parseSeats, stripControlCharacters, type CatalogVehicle } from './chat-nlu';

const catalog: CatalogVehicle[] = [
  {
    id: 'model-vf3',
    name: 'LV-Mini M4',
    slug: 'lv-mini-m4',
    category: 'Mini SUV',
    seats: 4,
    powertrain: 'Electric',
    brand: { name: 'Lạc Việt EV' },
    trims: [{ name: 'Eco', basePriceVnd: 240_000_000n, rangeKm: 210 }],
  },
  {
    id: 'model-vf5',
    name: 'LV-Urban C5',
    slug: 'lv-urban-c5',
    category: 'A-SUV',
    seats: 5,
    powertrain: 'Electric',
    brand: { name: 'Lạc Việt EV' },
    trims: [{ name: 'Plus', basePriceVnd: 468_000_000n, rangeKm: 326 }],
  },
  {
    id: 'model-vf9',
    name: 'LV-7 MPV',
    slug: 'lv-7-mpv',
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
    const matches = matchModels('So sánh LV-Urban C5 với LV-Mini M4', catalog);
    expect(matches.map((vehicle) => vehicle.slug)).toEqual(['lv-urban-c5', 'lv-mini-m4']);
  });

  it('matches both Lạc Việt display names and canonical slugs without duplicates', () => {
    const lacVietCatalog: CatalogVehicle[] = [
      {
        id: 'model-vf7',
        name: 'LV-Sport GT',
        slug: 'lv-sport-gt',
        category: 'Coupe',
        seats: 2,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Plus AWD', basePriceVnd: 999_000_000n, rangeKm: 540 }],
      },
      {
        id: 'model-vf5',
        name: 'LV-Urban C5',
        slug: 'lv-urban-c5',
        category: 'Sedan',
        seats: 5,
        powertrain: 'Electric',
        brand: { name: 'Lạc Việt EV' },
        trims: [{ name: 'Kèm pin', basePriceVnd: 548_000_000n, rangeKm: 410 }],
      },
    ];
    expect(matchModels('LV-Sport GT và LV-Urban C5 giá sao?', lacVietCatalog).map((v) => v.slug)).toEqual(['lv-sport-gt', 'lv-urban-c5']);
    expect(matchModels('LV-Sport GT lv-sport-gt', lacVietCatalog)).toHaveLength(1);
  });

  it('recognizes comparison and budget intent deterministically', () => {
    expect(analyzeMessage('So sánh LV-Urban C5 và LV-7 MPV', catalog).intent).toBe('COMPARISON');
    expect(analyzeMessage('Tư vấn xe dưới 700 triệu', catalog)).toMatchObject({ intent: 'PRICE', maxBudgetVnd: 700_000_000n });
    expect(analyzeMessage('Xe 7 chỗ nào phù hợp?', catalog).intent).toBe('SEATING');
  });

  it('removes control characters instead of treating them as content', () => {
    expect(stripControlCharacters('xin\u0000 chao\u200b')).toBe('xin  chao ');
  });

  it('treats lower-bound wording as a minimum, never as a ceiling', () => {
    // Filtering "từ 800 triệu" for <= 800 triệu answers the opposite question.
    expect(parseBudget('xe từ 800 triệu')).toEqual({ minVnd: 800_000_000n });
    expect(parseBudget('ít nhất 600 triệu')).toEqual({ minVnd: 600_000_000n });
    expect(parseBudget('từ 1 tỷ trở lên')).toEqual({ minVnd: 1_000_000_000n });
    expect(parseBudget('tối thiểu 900 triệu')).toEqual({ minVnd: 900_000_000n });
    expect(analyzeMessage('xe từ 800 triệu', catalog)).toMatchObject({ minBudgetVnd: 800_000_000n });
  });

  it('ignores astronomic budget amounts instead of throwing', () => {
    expect(parseBudget(`${'9'.repeat(300)} ty`)).toEqual({});
    expect(parseBudget(`${'9'.repeat(20)} trieu`)).toEqual({});
    expect(parseBudget('2 tỷ')).toEqual({ maxVnd: 2_000_000_000n });
    expect(parseBudget('800 triệu')).toEqual({ maxVnd: 800_000_000n });
  });

  it('reads compound amounts as one figure instead of the first half', () => {
    expect(parseBudget('khoảng 2 tỷ 500 triệu')).toEqual({ maxVnd: 2_500_000_000n });
    expect(parseBudget('1 tỷ 5')).toEqual({ maxVnd: 1_500_000_000n });
    expect(parseBudget('1 tỷ 200')).toEqual({ maxVnd: 1_200_000_000n });
    expect(parseBudget('2ty5')).toEqual({ maxVnd: 2_500_000_000n });
    expect(parseBudget('từ 1 tỷ 200 đến 2 tỷ')).toEqual({ minVnd: 1_200_000_000n, maxVnd: 2_000_000_000n });
    // Separate amounts keep their own bounds.
    expect(parseBudget('1 tỷ đến 2 tỷ')).toEqual({ minVnd: 1_000_000_000n, maxVnd: 2_000_000_000n });
  });

  it('parses seat counts phrased after the noun', () => {
    expect(parseSeats(normalizeText('xe có chỗ ngồi cho 7 người'))).toBe(7);
    expect(parseSeats(normalizeText('chỗ ngồi 5'))).toBe(5);
    expect(analyzeMessage('xe có chỗ ngồi cho 7 người', catalog)).toMatchObject({ intent: 'SEATING', minSeats: 7 });
  });

  it('routes a domain question to its domain instead of generic price words', () => {
    expect(analyzeMessage('sạc pin giá bao nhiêu', catalog).intent).toBe('CHARGING');
    expect(analyzeMessage('bảo dưỡng định kỳ giá bao nhiêu', catalog).intent).toBe('WARRANTY');
    expect(analyzeMessage('trả trước bao nhiêu', catalog).intent).toBe('FINANCING');
    expect(analyzeMessage('xe đi được bao nhiêu km', catalog).intent).toBe('RANGE');
    expect(analyzeMessage('pin dung lượng bao nhiêu', catalog).intent).toBe('CHARGING');
    expect(analyzeMessage('đặt lịch lái thử xe 7 chỗ', catalog).intent).toBe('TEST_DRIVE');
    expect(analyzeMessage('giá lăn bánh của LV-Urban C5', catalog).intent).toBe('PRICE');
    expect(analyzeMessage('xe nào rẻ nhất', catalog).intent).toBe('PRICE');
    expect(analyzeMessage('cảm ơn bạn', catalog).intent).toBe('GREETING');
  });

  it('routes insurance questions to WARRANTY, not GREETING', () => {
    expect(analyzeMessage('Bảo hiểm xe điện có bắt buộc không', catalog).intent).toBe('WARRANTY');
    expect(analyzeMessage('bảo hiểm thân vỏ bao nhiêu tiền', catalog).intent).toBe('WARRANTY');
    expect(analyzeMessage('chính sách đổi trả khiếu nại', catalog).intent).toBe('WARRANTY');
    expect(analyzeMessage('hoàn cọc khi hủy đơn', catalog).intent).toBe('WARRANTY');
  });

  it('routes promotion questions to PROMOTIONS', () => {
    expect(analyzeMessage('có chương trình ưu đãi gì không', catalog).intent).toBe('PROMOTIONS');
    expect(analyzeMessage('coupon giảm giá hiện tại', catalog).intent).toBe('PROMOTIONS');
    expect(analyzeMessage('khuyến mãi khi mua xe', catalog).intent).toBe('PROMOTIONS');
    expect(analyzeMessage('có quà tặng gì khi mua xe', catalog).intent).toBe('PROMOTIONS');
  });

  it('routes registration questions to REGISTRATION', () => {
    expect(analyzeMessage('thủ tục đăng ký biển số xe điện', catalog).intent).toBe('REGISTRATION');
    expect(analyzeMessage('đăng kiểm xe điện thế nào', catalog).intent).toBe('REGISTRATION');
    expect(analyzeMessage('lệ phí trước bạ bao nhiêu', catalog).intent).toBe('REGISTRATION');
  });

  it('routes trade-in questions to TRADE_IN', () => {
    expect(analyzeMessage('thu cũ đổi mới thế nào', catalog).intent).toBe('TRADE_IN');
    expect(analyzeMessage('định giá xe cũ ra sao', catalog).intent).toBe('TRADE_IN');
    expect(analyzeMessage('có nhận thu mua xe cũ không', catalog).intent).toBe('TRADE_IN');
  });

  it('routes referral questions to REFERRAL', () => {
    expect(analyzeMessage('giới thiệu bạn bè có quà gì', catalog).intent).toBe('REFERRAL');
    expect(analyzeMessage('mã giới thiệu lấy ở đâu', catalog).intent).toBe('REFERRAL');
    expect(analyzeMessage('mời bạn mua xe nhận ưu đãi', catalog).intent).toBe('REFERRAL');
  });

  it('routes bank loan questions to FINANCING', () => {
    expect(analyzeMessage('gói vay ngân hàng lãi suất bao nhiêu', catalog).intent).toBe('FINANCING');
    expect(analyzeMessage('điều kiện vay trả góp', catalog).intent).toBe('FINANCING');
    expect(analyzeMessage('trả nợ trước hạn có phí không', catalog).intent).toBe('FINANCING');
  });
});
