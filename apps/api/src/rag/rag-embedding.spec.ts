import { cosineSimilarity, embedText, fnv1a } from './rag-embedding';

const A4 = embedText('LV-Sport GT giá bao nhiêu?');

describe('fnv1a', () => {
  it('is deterministic and unsigned', () => {
    expect(fnv1a('bảo hành')).toBe(fnv1a('bảo hành'));
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('lv-sport-gt')).toBeGreaterThan(0);
    expect(fnv1a('lv-sedan-s8')).not.toBe(fnv1a('lv-sport-gt'));
  });
});

describe('embedText', () => {
  it('is deterministic for identical input', () => {
    expect(embedText('Xe 7 chỗ giá dưới 1 tỷ')).toEqual(embedText('Xe 7 chỗ giá dưới 1 tỷ'));
  });

  it('folds Vietnamese diacritics so "bao hanh" matches "bảo hành"', () => {
    expect(embedText('chính sách bảo hành')).toEqual(embedText('chinh sach bao hanh'));
  });

  it('produces the declared width and a unit vector for non-empty text', () => {
    expect(A4).toHaveLength(384);
    const norm = Math.sqrt(A4.reduce((sum, value) => sum + value * value, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('returns the zero vector for empty text', () => {
    const empty = embedText('   ');
    expect(empty).toHaveLength(384);
    expect(empty.every((value) => value === 0)).toBe(true);
  });

  it('rates related text clearly above unrelated text', () => {
    const query = embedText('bảo hành pin xe điện bao nhiêu năm');
    const related = embedText('Pin xe điện được bảo hành 10 năm hoặc 200.000 km.');
    const unrelated = embedText('Đặt lịch lái thử tại showroom gần nhất.');
    expect(cosineSimilarity(query, related)).toBeGreaterThan(cosineSimilarity(query, unrelated) + 0.15);
  });

  it('survives the JSON round-trip unchanged', () => {
    const roundTripped = JSON.parse(JSON.stringify(A4)) as number[];
    expect(cosineSimilarity(A4, roundTripped)).toBeCloseTo(1, 10);
  });
});

describe('cosineSimilarity', () => {
  it('bounds dot products into [-1, 1]', () => {
    const a = [1, 0, 0];
    const b = [-2, 0, 0];
    expect(cosineSimilarity(a, b)).toBe(-1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it('handles vectors of different lengths defensively', () => {
    expect(cosineSimilarity([0.5, 0.5], [0.5, 0.5, 0.5])).toBeCloseTo(0.5, 5);
  });
});
