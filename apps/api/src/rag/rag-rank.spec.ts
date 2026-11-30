import { embedText } from './rag-embedding';
import { buildDf, rankChunks, type RankableChunk } from './rag-rank';

function chunk(id: string, content: string, documentId = id): RankableChunk {
  return {
    documentId,
    ordinal: 0,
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
