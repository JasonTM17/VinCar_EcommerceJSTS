import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEEPSEEK_MODEL, RAG_LLM_MAX_TOKENS, RAG_LLM_MODEL } from './rag.constants';
import { RagLlmClient } from './rag-llm.client';

function config(env: Record<string, string | undefined> = {}) {
  return { get: (key: string) => env[key] } as unknown as ConfigService;
}

function okResponse(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

function requestBody(fetch: jest.SpyInstance) {
  return JSON.parse((fetch.mock.calls[0][1] as { body: string }).body) as {
    model: string;
    max_tokens: number;
    stream: boolean;
    messages: Array<{ role: string; content: string }>;
  };
}

describe('RagLlmClient', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('refuses to call any provider without an API key', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const client = new RagLlmClient(config({ DEEPSEEK_API_KEY: ' ', LONGCAT_API_KEY: '' }));
    await expect(client.complete('system', 'user')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('prefers DeepSeek when its key is configured', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(okResponse(' Trả lời có tham chiếu [1]. '));
    const client = new RagLlmClient(config({ DEEPSEEK_API_KEY: ' deepseek-secret ', LONGCAT_API_KEY: 'legacy-secret' }));

    await expect(client.complete('system prompt', 'user prompt')).resolves.toBe(' Trả lời có tham chiếu [1]. ');
    expect(fetch).toHaveBeenCalledWith(
      'https://api.deepseek.com/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer deepseek-secret' }),
      }),
    );
    expect(requestBody(fetch).model).toBe(DEEPSEEK_MODEL);
  });

  it('falls back to the legacy LongCat key when DeepSeek is not configured', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(okResponse('Trả lời [1].'));
    const client = new RagLlmClient(config({ LONGCAT_API_KEY: 'legacy-secret' }));

    await expect(client.complete('system', 'user')).resolves.toBe('Trả lời [1].');
    const [endpoint, init] = fetch.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(endpoint).toContain('api.longcat.chat');
    expect(init.headers.Authorization).toBe('Bearer legacy-secret');
    expect(requestBody(fetch).model).toBe(RAG_LLM_MODEL);
  });

  it('sends a bounded, non-streaming completion and returns the content', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(okResponse(' Trả lời có tham chiếu [1]. '));
    const client = new RagLlmClient(config({ DEEPSEEK_API_KEY: 'deepseek-secret' }));
    await expect(client.complete('system prompt', 'user prompt')).resolves.toBe(' Trả lời có tham chiếu [1]. ');

    const body = requestBody(fetch);
    expect(body.max_tokens).toBe(RAG_LLM_MAX_TOKENS);
    expect(body.stream).toBe(false);
    expect(body.messages).toEqual([
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'user prompt' },
    ]);
  });

  it('masks upstream failures with one generic unavailable error', async () => {
    const client = new RagLlmClient(config({ DEEPSEEK_API_KEY: 'deepseek-secret' }));

    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 401 }));
    await expect(client.complete('s', 'u')).rejects.toBeInstanceOf(ServiceUnavailableException);

    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not json', { status: 200 }));
    await expect(client.complete('s', 'u')).rejects.toBeInstanceOf(ServiceUnavailableException);

    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'x'.repeat(5_000) } }] }), { status: 200 }),
    );
    await expect(client.complete('s', 'u')).rejects.toBeInstanceOf(ServiceUnavailableException);

    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
    await expect(client.complete('s', 'u')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
