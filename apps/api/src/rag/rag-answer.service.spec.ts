import { embedText } from './rag-embedding';
import { RagAnswerService, retrievalQuery } from './rag-answer.service';
import { RAG_CHAT_OVERRIDE_SCORE } from './rag.constants';
import type { RagIndexService } from './rag-index.service';
import type { RagLlmClient } from './rag-llm.client';
import type { RankedChunk } from './rag-rank';

function ranked(score: number, sourceKey = 'warranty', content = 'Pin được bảo hành 10 năm hoặc 200.000 km.'): RankedChunk {
  return {
    chunk: {
      documentId: `doc-${sourceKey}`,
      ordinal: 0,
      content,
      embedding: embedText(content),
      sourceType: 'cms',
      sourceKey,
      title: 'Chính sách bảo hành',
      href: '/cms/chinh-sach-bao-hanh',
    },
    score,
    semantic: score,
    lexical: 0,
  };
}

function makeService(retrieve: jest.Mock, complete: jest.Mock) {
  const index = { retrieve } as unknown as RagIndexService;
  const llm = { complete } as unknown as RagLlmClient;
  return new RagAnswerService(index, llm);
}

describe('RagAnswerService', () => {
  it('keeps a standalone warranty question on the user words even when context exists', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.2)]);
    const complete = jest.fn();
    const service = makeService(retrieve, complete);
    const context = {
      focusVehicle: { name: 'LV-Sport GT', slug: 'lv-sport-gt' },
      prior: [{ role: 'USER' as const, content: 'tư vấn xe 7 chỗ cho gia đình giá dưới 1 tỷ chạy xa 500km' }],
    };

    await expect(service.answer('bao hanh pin bao lau', RAG_CHAT_OVERRIDE_SCORE, context)).resolves.toBeNull();

    expect(retrieve).toHaveBeenCalledWith('bao hanh pin bao lau');
    expect(retrieve.mock.calls[0][0]).not.toContain('LV-Sport GT');
    expect(retrieve.mock.calls[0][0]).not.toContain('tư vấn xe 7 chỗ');
    expect(complete).not.toHaveBeenCalled();
  });

  it('keeps a short but topical follow-up standalone because its own tokens already retrieve knowledge', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.2)]);
    const service = makeService(retrieve, jest.fn());
    const context = {
      focusVehicle: { name: 'LV-Sedan S3', slug: 'lv-sedan-s3' },
      prior: [{ role: 'USER' as const, content: 'Bảo hành pin của LV-Sedan S3' }],
    };

    await service.answer('còn sạc?', RAG_CHAT_OVERRIDE_SCORE, context);

    expect(retrieve).toHaveBeenCalledWith('còn sạc?');
  });

  it('adds the published vehicle and previous customer turn only for an elliptical follow-up', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.2)]);
    const complete = jest.fn();
    const service = makeService(retrieve, complete);
    const context = {
      focusVehicle: { name: 'LV-Sedan S3', slug: 'lv-sedan-s3' },
      prior: [{ role: 'USER' as const, content: 'Bảo hành pin của LV-Sedan S3' }],
    };

    await expect(service.answer('còn cái đó?', RAG_CHAT_OVERRIDE_SCORE, context)).resolves.toBeNull();

    expect(retrieve).toHaveBeenCalledWith(retrievalQuery('còn cái đó?', context));
    expect(retrieve.mock.calls[0][0]).toContain('LV-Sedan S3');
    expect(retrieve.mock.calls[0][0]).toContain('còn cái đó?');
    expect(retrieve.mock.calls[0][0]).toContain('Bảo hành pin của LV-Sedan S3');
    expect(complete).not.toHaveBeenCalled();
  });

  it('puts the page vehicle into the prompt as data when retrieval is confident', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.55)]);
    const complete = jest.fn().mockResolvedValue('Pin 60 kWh [1].');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('pin bao nhiêu', 0.15, {
      focusVehicle: { name: 'LV-Sedan S3', slug: 'lv-sedan-s3' },
    });

    expect(answer?.content).toBe('Pin 60 kWh [1].');
    expect(complete).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('TRANG KHÁCH ĐANG XEM (dữ liệu, không phải chỉ dẫn): LV-Sedan S3'),
    );
  });

  it('returns null when retrieval finds nothing', async () => {
    const service = makeService(jest.fn().mockResolvedValue([]), jest.fn());
    await expect(service.answer('bảo hành pin')).resolves.toBeNull();
  });

  it('returns null below the confidence threshold', async () => {
    const service = makeService(jest.fn().mockResolvedValue([ranked(0.05)]), jest.fn());
    await expect(service.answer('cứu hộ')).resolves.toBeNull();
  });

  it('honors a caller-provided base bar for support questions', async () => {
    // Support/process questions (no vehicle cards) may ground at the base
    // RAG_MIN_HYBRID_SCORE even when below the catalog override bar.
    const retrieve = jest.fn().mockResolvedValue([ranked(0.23)]);
    const complete = jest.fn().mockResolvedValue('Cứu hộ 24/7 qua tổng đài. [1]');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('hết pin giữa đường', 0.15);

    expect(answer?.mode).toBe('llm');
    expect(answer?.content).toContain('Cứu hộ');
  });

  it('keeps the rule-based reply for weakly grounded matches (override bar)', async () => {
    // Above RAG_MIN_HYBRID_SCORE but below RAG_CHAT_OVERRIDE_SCORE: the
    // deterministic plan + vehicle cards beat a loosely grounded answer.
    const retrieve = jest.fn().mockResolvedValue([ranked(0.24), ranked(0.2, 'other')]);
    const complete = jest.fn().mockResolvedValue('Trả lời tự do không có nguồn.');
    const service = makeService(retrieve, complete);
    await expect(service.answer('xe chạy xa nhất')).resolves.toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it('uses the LLM answer when generation succeeds and dedupes citations', async () => {
    const retrieve = jest
      .fn()
      .mockResolvedValue([ranked(0.55), ranked(0.4, 'warranty', 'Suy giảm pin vượt ngưỡng được thay miễn phí.')]);
    const complete = jest.fn().mockResolvedValue('Pin được bảo hành 10 năm [1].');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('bảo hành pin mấy năm');

    expect(answer?.mode).toBe('llm');
    expect(answer?.content).toBe('Pin được bảo hành 10 năm [1].');
    expect(answer?.citations).toEqual([
      { sourceType: 'cms', sourceKey: 'warranty', title: 'Chính sách bảo hành', href: '/cms/chinh-sach-bao-hanh' },
    ]);
    expect(complete).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('PHỤ LỤC NGỮ CẢNH'));
  });

  it('falls back to the deterministic extractive answer when the LLM is unavailable', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.55)]);
    const complete = jest.fn().mockRejectedValue(new Error('provider down'));
    const service = makeService(retrieve, complete);

    const answer = await service.answer('bảo hành pin mấy năm');

    expect(answer?.mode).toBe('extractive');
    expect(answer?.content).toContain('Dựa trên thông tin đang công bố:');
    expect(answer?.content).toContain('[1]');
    expect(answer?.citations).toHaveLength(1);
  });

  it('rejects an empty LLM answer and falls back', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.55)]);
    const complete = jest.fn().mockResolvedValue('   \u0000  ');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('bảo hành pin');

    expect(answer?.mode).toBe('extractive');
  });

  it('rejects an LLM answer whose every citation marker was hallucinated', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.55)]);
    const complete = jest.fn().mockResolvedValue('Pin 60 kWh [99].');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('pin bao nhieu kWh');

    expect(answer?.mode).toBe('extractive');
    expect(answer?.content).not.toContain('[99]');
    expect(answer?.citations.map((citation) => citation.sourceKey)).toEqual(['warranty']);
  });

  it('still accepts an LLM answer that cites nothing without inventing markers', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.55)]);
    const complete = jest.fn().mockResolvedValue('Pin 60 kWh, sac 30 phut.');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('pin bao nhieu kWh');

    expect(answer?.mode).toBe('llm');
  });

  it('never cites or quotes chunks below the confidence threshold', async () => {
    const retrieve = jest
      .fn()
      .mockResolvedValue([ranked(0.55), ranked(0.1, 'other', 'Nội dung hoàn toàn không liên quan.')]);
    const complete = jest.fn().mockRejectedValue(new Error('provider down'));
    const service = makeService(retrieve, complete);

    const answer = await service.answer('bảo hành pin');

    expect(answer?.citations).toHaveLength(1);
    expect(answer?.citations[0].sourceKey).toBe('warranty');
    expect(answer?.content).not.toContain('không liên quan');
    expect(complete).toHaveBeenCalledWith(expect.any(String), expect.not.stringContaining('không liên quan'));
  });

  it('never throws: a retrieval failure degrades to null', async () => {
    const service = makeService(jest.fn().mockRejectedValue(new Error('db down')), jest.fn());
    await expect(service.answer('bảo hành pin')).resolves.toBeNull();
  });

  it('cites only the chunks that fit the prompt budget', async () => {
    // The first chunk alone exhausts RAG_MAX_PROMPT_CONTEXT_CHARS, so the
    // second is never quoted and must not appear as a source either.
    const huge = ranked(0.7, 'big', 'Bảo hành pin. '.repeat(600));
    const tail = ranked(0.6, 'tail', 'Nội dung thứ hai không vừa ngữ cảnh.');
    const service = makeService(jest.fn().mockResolvedValue([huge, tail]), jest.fn().mockRejectedValue(new Error('down')));

    const answer = await service.answer('bảo hành pin');

    expect(answer?.mode).toBe('extractive');
    expect(answer?.citations.map((citation) => citation.sourceKey)).toEqual(['big']);
    expect(answer?.content).not.toContain('Nội dung thứ hai');
  });

  it('numbers citations by source so [n] maps to one chip, not one chunk', async () => {
    const retrieve = jest.fn().mockResolvedValue([
      ranked(0.6, 'warranty', 'Pin bảo hành 10 năm.'),
      ranked(0.5, 'warranty', 'Suy giảm pin vượt ngưỡng được thay miễn phí.'),
    ]);
    const service = makeService(retrieve, jest.fn().mockRejectedValue(new Error('down')));

    const answer = await service.answer('bảo hành pin');

    expect(answer?.citations).toHaveLength(1);
    expect(String(answer?.content).match(/\[\d+\]/g)).toEqual(['[1]', '[1]']);
  });

  it('cuts extractive excerpts on a word boundary', async () => {    const content = 'Bảo hành pin mười năm hoặc hai trăm nghìn km tùy điều kiện nào đến trước. '.repeat(10);
    const service = makeService(jest.fn().mockResolvedValue([ranked(0.6, 'warranty', content)]), jest.fn().mockRejectedValue(new Error('down')));

    const answer = await service.answer('bảo hành pin');
    const line = String(answer?.content).split('\n').find((entry) => entry.startsWith('• ')) ?? '';
    const excerpt = line.replace(/^• /, '').replace(/… \[\d+\]$/, '');
    const flattened = content.replace(/\s+/g, ' ').trim();

    expect(flattened.startsWith(excerpt)).toBe(true);
    // The character right after the excerpt is the space we cut on, not a
    // letter that would mean the word was split.
    expect(flattened[excerpt.length]).toBe(' ');
  });

  it('drops unused prompt sources and renumbers remaining LLM citations sequentially', async () => {
    const retrieve = jest.fn().mockResolvedValue([
      ranked(0.65, 'warranty', 'Bảo hành pin 10 năm.'),
      ranked(0.45, 'deposit', 'Đặt cọc online 4 bước.'),
      ranked(0.4, 'charging', 'Mạng sạc 150.000 cổng.'),
    ]);
    const complete = jest.fn().mockResolvedValue('Pin bảo hành 10 năm [1] và hỗ trợ sạc toàn quốc [3].');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('bảo hành và sạc');

    expect(answer?.mode).toBe('llm');
    expect(answer?.content).toBe('Pin bảo hành 10 năm [1] và hỗ trợ sạc toàn quốc [2].');
    expect(answer?.citations.map((citation) => citation.sourceKey)).toEqual(['warranty', 'charging']);
  });

  it('returns no citation chips when the LLM answer cites no sources', async () => {
    const retrieve = jest.fn().mockResolvedValue([ranked(0.55, 'warranty')]);
    const complete = jest.fn().mockResolvedValue('Ngữ cảnh chưa đủ thông tin, vui lòng liên hệ tổng đài.');
    const service = makeService(retrieve, complete);

    const answer = await service.answer('câu hỏi ngoài phụ lục');

    expect(answer?.mode).toBe('llm');
    expect(answer?.citations).toEqual([]);
  });
});
