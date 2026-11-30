import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RAG_LLM_MAX_TOKENS, RAG_LLM_MODEL } from './rag.constants';
import { RagLlmClient } from './rag-llm.client';

function config(key?: string) {
  return { get: () => key } as unknown as ConfigService;
}

function okResponse(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
}

describe('RagLlmClient', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('refuses to call the provider without an API key', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    const client = new RagLlmClient(config('  '));
    await expect(client.complete('system', 'user')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends a bounded, non-streaming completion and returns the content', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(okResponse(' Trả lời có tham chiếu [1]. '));
    const client = new RagLlmClient(config('server-secret'));
    await expect(client.complete('system prompt', 'user prompt')).resolves.toBe(' Trả lời có tham chiếu [1]. ');
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/chat/completions'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer server-secret' }),
      }),
    );
    const body = JSON.parse((fetch.mock.calls[0][1] as { body: string }).body) as {
      model: string;
      max_tokens: number;
      stream: boolean;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe(RAG_LLM_MODEL);
    expect(body.max_tokens).toBe(RAG_LLM_MAX_TOKENS);
    expect(body.stream).toBe(false);
    expect(body.messages).toEqual([
      { role: 'system', content: 'system prompt' },
      { role: 'user', content: 'user prompt' },
    ]);
  });

  it('masks upstream failures with one generic unavailable error', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('boom', { status: 502 }));
    const client = new RagLlmClient(config('server-secret'));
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
