import { analyzeReviewPsychology, redactQuote, reviewDigestParagraphs } from './rag-review-digest';

describe('rag review digest', () => {
  it('returns an honest empty analysis and no knowledge paragraphs without reviews', () => {
    const analysis = analyzeReviewPsychology([]);
    expect(analysis.count).toBe(0);
    expect(analysis.averageRating).toBe(0);
    expect(analysis.distribution).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    expect(analysis.aspects).toEqual([]);
    expect(analysis.quotes).toEqual([]);
    expect(reviewDigestParagraphs('LV-5 SUV', [])).toEqual([]);
  });

  it('counts only valid star ratings and computes the exact distribution', () => {
    const analysis = analyzeReviewPsychology([
      { rating: 5, body: 'Xe tốt.' },
      { rating: 4, body: 'Ổn.' },
      { rating: 2, body: 'Không hài lòng.' },
      { rating: 9 as unknown as number, body: 'Dữ liệu hỏng.' },
      { rating: 0 as unknown as number, body: 'Dữ liệu hỏng.' },
    ]);
    expect(analysis.count).toBe(3);
    expect(analysis.averageRating).toBeCloseTo(11 / 3);
    expect(analysis.distribution).toEqual({ 1: 0, 2: 1, 3: 0, 4: 1, 5: 1 });
  });

  it('maps mentions to aspects at word boundaries and never invents an aspect', () => {
    const analysis = analyzeReviewPsychology([
      {
        rating: 5,
        body: 'Công nghệ màn hình tốt, thiết kế đẹp. Pin đi 420 km, sạc nhanh ổn. Gia đình tôi có hai con nhỏ nên cốp rộng rất tiện.',
      },
      { rating: 4, body: 'Giá hợp lý nhờ thuê pin, trả góp nhẹ nhàng.' },
    ]);
    const keys = analysis.aspects.map((aspect) => aspect.key);
    expect(keys).toEqual(expect.arrayContaining(['range', 'family', 'price', 'design']));
    const family = analysis.aspects.find((aspect) => aspect.key === 'family');
    // "công nghệ" contains the letters "con" but is not a family mention.
    expect(family?.mentions).toBe(1);
    const price = analysis.aspects.find((aspect) => aspect.key === 'price');
    expect(price?.mentions).toBe(1);
  });

  it('marks a positive aspect as a strength and a negative-heavy aspect as friction', () => {
    const analysis = analyzeReviewPsychology([
      { rating: 5, body: 'Vận hành êm, cảm giác lái đầm và cách âm tốt.' },
      { rating: 5, body: 'Xe chạy êm, tăng tốc mạnh, rất đáng tiền.' },
      { rating: 2, body: 'Giá quá cao, ngân sách của tôi không theo được, phí phát sinh nhiều.' },
      { rating: 2, body: 'Giá đắt so với trang bị, tôi thấy không đáng.' },
    ]);
    expect(analysis.strengths.map((aspect) => aspect.key)).toContain('performance');
    expect(analysis.frictions.map((aspect) => aspect.key)).toContain('price');
  });

  it('redacts direct contact details from quotes without mangling VND prices', () => {
    expect(redactQuote('Liên hệ 0912 345 678 hoặc minh.an@example.com để hỏi thêm')).toBe(
      'Liên hệ [liên hệ riêng] hoặc [liên hệ riêng] để hỏi thêm',
    );
    expect(redactQuote('Giá lăn bánh 1.000.000.000 đ, bản thấp hơn 700000000 đ')).toBe(
      'Giá lăn bánh 1.000.000.000 đ, bản thấp hơn 700000000 đ',
    );
    expect(redactQuote('Xe   chạy\nêm và ổn định')).toBe('Xe chạy êm và ổn định');
  });

  it('builds deterministic Vietnamese knowledge paragraphs with the model name and evidence', () => {
    const reviews = [
      {
        rating: 5,
        body: 'Pin đi được hơn 400 km, sạc nhanh ở trạm rất tiện. Gia đình tôi ba người lớn và hai con nhỏ, không gian rộng, cốp để được xe đẩy.',
      },
      {
        rating: 2,
        body: 'Giá hơi cao so với ngân sách, thủ tục giao xe ở đại lý chậm và nhân viên ít cập nhật. Xe vận hành êm nhưng tôi vẫn lo trạm sạc ở tỉnh.',
      },
      { rating: 4, body: 'Dịch vụ bảo dưỡng tốt, nhân viên đại lý nhiệt tình, bàn giao đúng hẹn.' },
    ];
    const first = reviewDigestParagraphs('LV-5 SUV', reviews);
    const second = reviewDigestParagraphs('LV-5 SUV', reviews);
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThanOrEqual(3);
    const text = first.join(' ');
    expect(text).toContain('Khách hàng đã mua LV-5 SUV');
    expect(text).toContain('3 đánh giá');
    expect(text).toContain('điểm trung bình 3.7/5');
    expect(text).toContain('Khách hàng nói:');
    expect(text).toContain('2 sao');
    // No contact leakage or reviewer identity in the corpus text.
    expect(text).not.toMatch(/@/);
  });
});
