import { alignLlmCitations, buildKnowledgeContext, type RagCitation } from './rag-citations';
import type { RankedChunk } from './rag-rank';

function citation(key: string, title = key): RagCitation {
  return { sourceType: 'cms', sourceKey: key, title, href: `/cms/${key}` };
}

function ranked(key: string, ordinal = 0, content = 'Nội dung mẫu.'): RankedChunk {
  return {
    chunk: {
      documentId: `doc-${key}`,
      ordinal,
      content,
      embedding: [],
      sourceType: 'cms',
      sourceKey: key,
      title: `Tài liệu ${key}`,
      href: `/cms/${key}`,
    },
    score: 0.5,
    semantic: 0.5,
    lexical: 0.5,
  };
}

describe('rag-citations', () => {
  it('flags an answer whose only citation markers were out of range', () => {
    const aligned = alignLlmCitations('Pin bảo hành 10 năm [99].', [citation('warranty')]);

    expect(aligned.strippedAny).toBe(true);
    expect(aligned.citations).toEqual([]);
    expect(aligned.content).not.toContain('[99]');
  });

  it('leaves strippedAny false when every marker maps to a prompt source', () => {
    const aligned = alignLlmCitations('Bảo hành pin 10 năm [1].', [citation('warranty')]);

    expect(aligned.strippedAny).toBe(false);
    expect(aligned.citations.map((item) => item.sourceKey)).toEqual(['warranty']);
  });

  it('builds deduplicated 1-based context within the prompt character budget', () => {
    const { context, used, citations } = buildKnowledgeContext([
      ranked('a', 0, 'Đoạn một.'),
      ranked('a', 1, 'Đoạn hai.'),
      ranked('b', 0, 'Đoạn ba.'),
    ]);

    expect(used).toHaveLength(3);
    expect(citations.map((item) => item.sourceKey)).toEqual(['a', 'b']);
    expect(context).toContain('[1] Tài liệu a — Đoạn một.');
    expect(context).toContain('[1] Tài liệu a — Đoạn hai.');
    expect(context).toContain('[2] Tài liệu b — Đoạn ba.');
  });

  it('drops unused prompt sources and renumbers remaining [n] markers sequentially', () => {
    const promptSources = [citation('warranty'), citation('deposit'), citation('charging')];
    const aligned = alignLlmCitations(
      'Mạng sạc phủ rộng [3], bảo hành pin 10 năm [1][3].',
      promptSources,
    );

    expect(aligned.citations.map((item) => item.sourceKey)).toEqual(['charging', 'warranty']);
    expect(aligned.content).toBe('Mạng sạc phủ rộng [1], bảo hành pin 10 năm [2][1].');
  });

  it('normalizes comma-grouped brackets and removes out-of-range citation numbers', () => {
    const promptSources = [citation('warranty'), citation('deposit')];
    const aligned = alignLlmCitations(
      'Pin bảo hành 10 năm [2, 99]. Tổng đài hỗ trợ [0].',
      promptSources,
    );

    expect(aligned.citations.map((item) => item.sourceKey)).toEqual(['deposit']);
    expect(aligned.content).toBe('Pin bảo hành 10 năm [1]. Tổng đài hỗ trợ.');
  });

  it('returns empty citations when the LLM cites no source markers', () => {
    const promptSources = [citation('warranty'), citation('deposit')];
    const aligned = alignLlmCitations('Doanh thu tháng này tăng 12% so với tháng trước.', promptSources);

    expect(aligned.citations).toEqual([]);
    expect(aligned.content).toBe('Doanh thu tháng này tăng 12% so với tháng trước.');
  });
});
