import { retrievalQuery } from './rag-answer.service';
import { embedText } from './rag-embedding';
import { buildDf, rankChunks, type RankableChunk } from './rag-rank';
import { RAG_CHAT_OVERRIDE_SCORE, RAG_MIN_HYBRID_SCORE } from './rag.constants';

function chunk(id: string, content: string, documentId = id, ordinal = 0): RankableChunk {
  return {
    documentId,
    ordinal,
    content,
    embedding: embedText(content),
    sourceType: 'cms',
    sourceKey: id,
    title: id,
    href: null,
  };
}

function typedChunk(sourceType: 'cms' | 'vehicle' | 'builtin', sourceKey: string, ordinal: number, content: string): RankableChunk {
  return { ...chunk(sourceKey, content, `doc-${sourceKey}`, ordinal), sourceType };
}

const warranty = chunk('warranty', 'Pin xe điện được bảo hành 10 năm hoặc 200.000 km, tùy điều kiện nào đến trước.');
const deposit = chunk('deposit', 'Đặt cọc giữ xe trong 48 giờ; tiền cọc là 10% tổng báo giá.');
const testDrive = chunk('test-drive', 'Đặt lịch lái thử miễn phí tại showroom hoặc tận nhà theo khung giờ còn trống.');

describe('rankChunks', () => {
  const corpus = [warranty, deposit, testDrive];
  const df = buildDf(corpus);

  it('puts the semantically matching chunk first for a paraphrased query', () => {
    const ranked = rankChunks('xe điện bảo hành pin mấy năm', corpus, df, 3);
    expect(ranked[0].chunk.sourceKey).toBe('warranty');
    expect(ranked[0].score).toBeGreaterThan(0.15);
  });

  it('keeps exact-name lexical evidence on top', () => {
    const ranked = rankChunks('48 giờ giữ xe', corpus, df, 3);
    expect(ranked[0].chunk.sourceKey).toBe('deposit');
  });

  it('caps contributions per document', () => {
    const a1 = chunk('a-1', 'Bảo hành pin 10 năm.', 'doc-a');
    const a2 = { ...chunk('a-2', 'Bảo hành pin vượt ngưỡng được thay mới miễn phí.', 'doc-a'), ordinal: 1 };
    const a3 = { ...chunk('a-3', 'Bảo hành pin là cam kết dài hạn của hãng.', 'doc-a'), ordinal: 2 };
    const b1 = chunk('b-1', 'Bảo hành pin áp dụng cho chủ xe đầu tiên.', 'doc-b');
    const ranked = rankChunks('bảo hành pin xe điện', [a1, a2, a3, b1], buildDf([a1, a2, a3, b1]), 3, 2);
    expect(ranked.filter((entry) => entry.chunk.documentId === 'doc-a').length).toBeLessThanOrEqual(2);
    expect(ranked).toHaveLength(3);
  });

  it('breaks ties deterministically by document id then ordinal', () => {
    const twinA = chunk('same', 'Giữ xe 48 giờ.', 'doc-b');
    const twinB = { ...chunk('same', 'Giữ xe 48 giờ.', 'doc-a'), sourceKey: 'same-b' };
    const ranked = rankChunks('giữ xe', [twinA, twinB], buildDf([twinA, twinB]), 2);
    expect(ranked.map((entry) => entry.chunk.documentId)).toEqual(['doc-a', 'doc-b']);
  });

  it('returns nothing for empty queries or empty corpora', () => {
    expect(rankChunks('   ', corpus, df, 3)).toEqual([]);
    expect(rankChunks('bảo hành', [], new Map(), 3)).toEqual([]);
    expect(rankChunks('bảo hành', corpus, df, 0)).toEqual([]);
  });
});

describe('buildDf', () => {
  it('counts documents per folded token, not raw occurrences', () => {
    const repeated = chunk('repeat', 'giữ xe giữ xe giữ xe');
    const df = buildDf([repeated]);
    expect(df.get('giu')).toBe(1);
    expect(df.get('xe')).toBe(1);
  });
});

/**
 * Exact shape measured in the production index: two knowledge CMS pages split
 * into six chunks, eleven one-chunk vehicle fact sheets and one builtin support
 * chunk (18 chunks across 14 documents). The vehicle sheets deliberately keep
 * the production "Thuê pin"/"Kèm pin" trim names: they share both retrieval
 * tokens in "bao hanh pin bao lau" ("hành" via "vận hành", "pin" via those
 * trims), which is what made context-driven corpus competition measurable.
 */
describe('rankChunks knowledge/noise separation (production-shaped thin corpus)', () => {
  const corpus: RankableChunk[] = [
    typedChunk(
      'cms',
      'chinh-sach-bao-hanh',
      0,
      'Hậu mãi Chính sách bảo hành & hậu mãi Cam kết dài hạn cho mọi dòng xe điện Mọi xe điện được bảo hành 10 năm hoặc 200.000 km, tùy điều kiện nào đến trước.',
    ),
    typedChunk(
      'cms',
      'chinh-sach-bao-hanh',
      1,
      'Bảo hành pin Pin xe điện được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Suy giảm dung lượng pin vượt ngưỡng cam kết sẽ được thay thế miễn phí tại các xưởng dịch vụ ủy quyền. Bảo hành áp dụng cho chủ xe đầu tiên và các chủ xe kế tiếp theo quy định hiện hành.',
    ),
    typedChunk(
      'cms',
      'chinh-sach-bao-hanh',
      2,
      'Dịch vụ cứu hộ & bảo dưỡng Khách hàng được cứu hộ miễn phí trong 3 năm đầu trên toàn quốc, hỗ trợ 24/7 qua tổng đài 1900 26 02 88. Bảo dưỡng định kỳ bắt đầu từ 8.000 km hoặc 6 tháng. Mạng lưới xưởng dịch vụ phủ 63 tỉnh thành.',
    ),
    typedChunk(
      'cms',
      'huong-dan-dat-coc',
      0,
      'Mua xe Hướng dẫn đặt cọc & thanh toán Đặt cọc online trong 4 bước Chọn mẫu xe và phiên bản, dự toán chi phí lăn bánh, chọn showroom bàn giao rồi thanh toán tiền cọc 10% tổng báo giá.',
    ),
    typedChunk(
      'cms',
      'huong-dan-dat-coc',
      1,
      'Quy trình 4 bước Bước 1: cấu hình xe và tạo báo giá tại trang Cấu hình. Bước 2: kiểm tra chi phí lăn bánh và phương án trả góp. Bước 3: chọn showroom bàn giao xe trên toàn quốc. Bước 4: thanh toán tiền cọc bằng VNPAY-QR, thẻ ATM nội địa hoặc thẻ quốc tế; hệ thống giữ xe cho bạn trong 48 giờ.',
    ),
    typedChunk(
      'cms',
      'huong-dan-dat-coc',
      2,
      'Chính sách hoàn cọc Tiền cọc được hoàn lại đầy đủ khi khách hàng hủy đơn trước khi xe được phân bổ. Sau khi xe đã được phân bổ, việc hủy đơn xem xét theo chính sách của showroom bàn giao; yêu cầu hoàn cọc được quản trị viên duyệt trong mục Vận hành.',
    ),
    typedChunk(
      'vehicle',
      'lv-mini-m4',
      0,
      'LV-Mini M4 — phân khúc Mini, 4 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Thuê pin giá từ 240.000.000 ₫, tầm di chuyển 235 km; Kèm pin giá từ 322.000.000 ₫, tầm di chuyển 235 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-urban-c5',
      0,
      'LV-Urban C5 — phân khúc Sedan, 5 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Thuê pin giá từ 468.000.000 ₫, tầm di chuyển 410 km; Kèm pin giá từ 548.000.000 ₫, tầm di chuyển 410 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-5-suv',
      0,
      'LV-5 SUV — phân khúc SUV, 5 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Eco giá từ 675.000.000 ₫, tầm di chuyển 440 km; Plus giá từ 765.000.000 ₫, tầm di chuyển 420 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-sport-gt',
      0,
      'LV-Sport GT — phân khúc Coupe, 2 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Base giá từ 850.000.000 ₫, tầm di chuyển 480 km; Plus AWD (450 HP) giá từ 999.000.000 ₫, tầm di chuyển 540 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-7-mpv',
      0,
      'LV-7 MPV — phân khúc MPV, 7 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Eco 7 Chỗ giá từ 1.566.000.000 ₫, tầm di chuyển 626 km; Plus 6 Chỗ Ghế Cơ Trưởng giá từ 2.114.000.000 ₫, tầm di chuyển 602 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-cargo-v9',
      0,
      'LV-Cargo V9 — phân khúc Van, 2 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Tiêu chuẩn (Thuê pin) giá từ 245.000.000 ₫, tầm di chuyển 300 km; Kèm pin (Tải 900 kg) giá từ 295.000.000 ₫, tầm di chuyển 300 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-7-prestige',
      0,
      'LV-7 Prestige — phân khúc SUV, 7 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Standard giá từ 950.000.000 ₫, tầm di chuyển 540 km; Plus giá từ 1.064.000.000 ₫, tầm di chuyển 600 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-city-h3',
      0,
      'LV-City H3 — phân khúc Hatchback, 5 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Standard giá từ 295.000.000 ₫, tầm di chuyển 310 km; Plus giá từ 330.000.000 ₫, tầm di chuyển 355 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-pickup-p6',
      0,
      'LV-Pickup P6 — phân khúc Pickup, 5 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Standard giá từ 620.000.000 ₫, tầm di chuyển 410 km; Plus giá từ 694.000.000 ₫, tầm di chuyển 480 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-sedan-s3',
      0,
      'LV-Sedan S3 — phân khúc Sedan, 5 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Standard giá từ 479.000.000 ₫, tầm di chuyển 430 km; Plus giá từ 536.000.000 ₫, tầm di chuyển 495 km.',
    ),
    typedChunk(
      'vehicle',
      'lv-trail-x7',
      0,
      'LV-Trail X7 — phân khúc SUV, 5 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Standard 4x4 giá từ 820.000.000 ₫, tầm di chuyển 460 km; Expedition giá từ 910.000.000 ₫, tầm di chuyển 520 km.',
    ),
    typedChunk(
      'builtin',
      'support-facts',
      0,
      'Lạc Việt EV bảo hành 10 năm hoặc 200.000 km, tùy điều kiện nào đến trước. Mạng lưới VIETCHARGE hơn 150.000+ cổng sạc trên toàn quốc; dịch vụ hậu mãi tại 63 tỉnh thành. Tổng đài hỗ trợ khách hàng: 1900 26 02 88.',
    ),
  ];
  const df = buildDf(corpus);
  const topScore = (query: string) => rankChunks(query, corpus, df, 4)[0]?.score ?? 0;
  const focusContext = {
    focusVehicle: { name: 'LV-Sport GT', slug: 'lv-sport-gt' },
    prior: [
      {
        role: 'USER' as const,
        content:
          'tư vấn xe 7 chỗ cho gia đình có trẻ nhỏ, giá dưới 1 tỷ, chạy xa tối thiểu 500km, nội thất rộng, hàng ghế thứ ba thoải mái',
      },
      { role: 'ASSISTANT' as const, content: 'Các mẫu đáp ứng nhu cầu từ 7 chỗ.' },
    ],
  };

  it('matches the measured production corpus shape', () => {
    expect(corpus).toHaveLength(18);
    expect(new Set(corpus.map((entry) => entry.documentId)).size).toBe(14);
    expect(corpus.filter((entry) => entry.sourceType === 'cms')).toHaveLength(6);
    expect(corpus.filter((entry) => entry.sourceType === 'vehicle')).toHaveLength(11);
    expect(corpus.filter((entry) => entry.sourceType === 'builtin')).toHaveLength(1);
  });

  it('grounds warranty policy questions in the warranty page far above the base bar', () => {
    for (const query of ['chính sách bảo hành thế nào?', 'bảo hành pin bao lâu', 'điều kiện được bảo hành']) {
      const ranked = rankChunks(query, corpus, df, 4);
      expect(ranked[0].chunk.sourceKey).toBe('chinh-sach-bao-hanh');
      expect(ranked[0].score).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
    }
  });

  it('keeps a warranty question on the user words even with a focused vehicle and noisy prior turn', () => {
    // Regression evidence from the production-shaped corpus: concatenating the
    // same context put unrelated vehicle/CMS chunks ahead of the battery
    // warranty chunk and pushed it outside top-k. The standalone question must
    // therefore be the retrieval query even when context exists for the prompt.
    const query = retrievalQuery('bao hanh pin bao lau', focusContext);
    expect(query).toBe('bao hanh pin bao lau');

    const ranked = rankChunks(query, corpus, df, 4);
    expect(ranked[0].chunk.sourceKey).toBe('chinh-sach-bao-hanh');
    expect(ranked[0].chunk.ordinal).toBe(1);
    expect(ranked[0].score).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
  });

  it('keeps off-topic weather/smalltalk noise below the base bar even with page context', () => {
    // Before frame-word filtering this scored ~0.25 purely on shared frame
    // features; before context isolation, prepending "LV-Sport GT" pulled its
    // vehicle sheet to ~0.292. Both paths must stay closed.
    const query = retrievalQuery('thời tiết hôm nay thế nào', focusContext);
    expect(query).toBe('thời tiết hôm nay thế nào');
    expect(topScore(query)).toBeLessThan(RAG_MIN_HYBRID_SCORE);
    expect(topScore('hôm nay trời đẹp quá')).toBeLessThan(RAG_MIN_HYBRID_SCORE);
  });

  it('keeps thin but genuine knowledge questions answerable at the base bar', () => {
    // No intent cue matches these, so they land on the FALLBACK intent; their
    // retrieval confidence must come from real content tokens, not frame words.
    for (const query of ['pin có bị chai không', 'cứu hộ có tính phí không']) {
      const ranked = rankChunks(query, corpus, df, 4);
      const knowledgeHit = ranked.find((entry) => entry.chunk.sourceKey === 'chinh-sach-bao-hanh');
      expect(knowledgeHit).toBeDefined();
      expect(knowledgeHit?.score).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
    }
  });

  it('keeps catalog retrieval strong enough for the strict override bar', () => {
    const sport = rankChunks('LV-Sport GT giá bao nhiêu', corpus, df, 4);
    expect(sport[0].chunk.sourceKey).toBe('lv-sport-gt');
    expect(sport[0].score).toBeGreaterThanOrEqual(RAG_CHAT_OVERRIDE_SCORE);

    const sevenSeats = rankChunks('xe 7 chỗ', corpus, df, 4);
    expect(sevenSeats[0].chunk.sourceType).toBe('vehicle');
    expect(sevenSeats[0].score).toBeGreaterThanOrEqual(RAG_CHAT_OVERRIDE_SCORE);
  });

  it('uses conversation context only for an elliptical follow-up', () => {
    const query = retrievalQuery('còn cái đó?', focusContext);
    expect(query).toContain('còn cái đó?');
    expect(query).toContain('LV-Sport GT');
    expect(query).toContain('tư vấn xe 7 chỗ');

    const ranked = rankChunks(query, corpus, df, 4);
    expect(ranked[0].chunk.sourceType).toBe('vehicle');
    expect(ranked[0].score).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
  });

  it('keeps the golden warranty bigram even though "bao" alone is a frame word', () => {
    // "bảo hành" is the warranty term: dropping the frame unigram w:bao must
    // not cost the b:bao|hanh bigram evidence.
    const ranked = rankChunks('bảo hành', corpus, df, 4);
    expect(ranked.length).toBeGreaterThan(0);
    expect(ranked[0].chunk.sourceKey).toBe('chinh-sach-bao-hanh');
    expect(ranked[0].score).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
  });

  it('returns nothing for a query made only of question-frame words', () => {
    // "thế nào?" carries no topic at all; retrieval must stay silent instead
    // of matching every chunk that happens to contain "thế"/"nào".
    expect(rankChunks('thế nào', corpus, df, 4)).toEqual([]);
  });
});
