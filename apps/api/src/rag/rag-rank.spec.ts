import { embedText } from './rag-embedding';
import { buildDf, rankChunks, type RankableChunk } from './rag-rank';
import { RAG_MIN_HYBRID_SCORE } from './rag.constants';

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
 * Retrieval confidence separation on a corpus shaped like the seeded
 * production index: the two knowledge CMS pages, vehicle fact sheets and the
 * builtin support facts. These tests pin the regression that let question
 * frame words ("thế nào", "bao lâu") inflate off-topic noise toward the
 * confidence bar while thin but genuine knowledge questions could not reach
 * the base bar at all.
 */
describe('rankChunks knowledge/noise separation (production-shaped corpus)', () => {
  const warrantyHero = chunk(
    'chinh-sach-bao-hanh',
    'Hậu mãi Chính sách bảo hành & hậu mãi Cam kết dài hạn cho mọi dòng xe điện Mọi xe điện được bảo hành 10 năm hoặc 200.000 km, tùy điều kiện nào đến trước.',
    'doc-warranty',
    0,
  );
  const warrantyPin = chunk(
    'chinh-sach-bao-hanh',
    'Bảo hành pin Pin xe điện được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Suy giảm dung lượng pin vượt ngưỡng cam kết sẽ được thay thế miễn phí tại các xưởng dịch vụ ủy quyền. Bảo hành áp dụng cho chủ xe đầu tiên và các chủ xe kế tiếp theo quy định hiện hành.',
    'doc-warranty',
    1,
  );
  const warrantyRescue = chunk(
    'chinh-sach-bao-hanh',
    'Dịch vụ cứu hộ & bảo dưỡng Khách hàng được cứu hộ miễn phí trong 3 năm đầu trên toàn quốc, hỗ trợ 24/7 qua tổng đài 1900 26 02 88. Bảo dưỡng định kỳ bắt đầu từ 8.000 km hoặc 6 tháng. Mạng lưới xưởng dịch vụ phủ 63 tỉnh thành.',
    'doc-warranty',
    2,
  );
  const depositRefund = chunk(
    'huong-dan-dat-coc',
    'Chính sách hoàn cọc Tiền cọc được hoàn lại đầy đủ khi khách hàng hủy đơn trước khi xe được phân bổ. Sau khi xe đã được phân bổ, việc hủy đơn xem xét theo chính sách của showroom bàn giao; yêu cầu hoàn cọc được quản trị viên duyệt trong mục Vận hành.',
    'doc-deposit',
    0,
  );
  const vehicleSheet = chunk(
    'vf-7',
    'LV-Sport GT — phân khúc Coupe, 2 chỗ, vận hành Electric, thương hiệu Lạc Việt EV. Các phiên bản đang mở bán: Base giá từ 850.000.000 ₫, tầm di chuyển 480 km; Plus AWD (450 HP) giá từ 999.000.000 ₫, tầm di chuyển 540 km.',
    'doc-vehicle',
    0,
  );
  const supportFacts = chunk(
    'support-facts',
    'Lạc Việt EV bảo hành 10 năm hoặc 200.000 km, tùy điều kiện nào đến trước. Mạng lưới VIETCHARGE hơn 150.000+ cổng sạc trên toàn quốc; dịch vụ hậu mãi tại 63 tỉnh thành. Tổng đài hỗ trợ khách hàng: 1900 26 02 88.',
    'doc-builtin',
    0,
  );
  const corpus = [warrantyHero, warrantyPin, warrantyRescue, depositRefund, vehicleSheet, supportFacts];
  const df = buildDf(corpus);
  const topScore = (query: string) => rankChunks(query, corpus, df, 4)[0]?.score ?? 0;

  it('grounds warranty policy questions in the warranty page far above the base bar', () => {
    for (const query of ['chính sách bảo hành thế nào?', 'bảo hành pin bao lâu', 'điều kiện được bảo hành']) {
      const ranked = rankChunks(query, corpus, df, 4);
      expect(ranked[0].chunk.sourceKey).toBe('chinh-sach-bao-hanh');
      expect(ranked[0].score).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
    }
  });

  it('keeps off-topic weather/smalltalk noise below the base bar', () => {
    // Before frame-word filtering this scored ~0.25 purely on the shared
    // question-frame features w:the/w:nao — nearly overlapping the strict bar
    // and far above the base bar, which is why genuine fallback questions had
    // to be held to the strict bar.
    expect(topScore('thời tiết hôm nay thế nào')).toBeLessThan(RAG_MIN_HYBRID_SCORE);
    expect(topScore('hôm nay trời đẹp quá')).toBeLessThan(RAG_MIN_HYBRID_SCORE);
  });

  it('keeps thin but genuine knowledge questions answerable at the base bar', () => {
    // No intent cue matches these, so they land on the FALLBACK intent; their
    // retrieval confidence must come from real content tokens, not frame words.
    expect(topScore('pin có bị chai không')).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
    expect(topScore('cứu hộ có tính phí không')).toBeGreaterThanOrEqual(RAG_MIN_HYBRID_SCORE);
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
