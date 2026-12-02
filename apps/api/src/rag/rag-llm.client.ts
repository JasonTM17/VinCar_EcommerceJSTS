import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEEPSEEK_BASE_URL,
  DEEPSEEK_MODEL,
  DEEPSEEK_TIMEOUT_MS,
  RAG_LLM_ENDPOINT,
  RAG_LLM_MAX_RESPONSE_BYTES,
  RAG_LLM_MAX_TOKENS,
  RAG_LLM_MODEL,
  RAG_LLM_TIMEOUT_MS,
} from './rag.constants';

const UNAVAILABLE = 'AI generation is temporarily unavailable.';
const MAX_OUTPUT_CHARS = 4_000;

interface ProviderPlan {
  name: 'deepseek' | 'longcat';
  endpoint: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

/**
 * OpenAI-compatible chat completion used by RAG generation. DeepSeek is the
 * primary provider (`DEEPSEEK_API_KEY`); the legacy LongCat key still works so
 * existing deployments keep generating. Hardened: bounded max_tokens, bounded
 * response bytes, hard timeout, and upstream errors masked to one generic
 * message. Callers must always have an offline (extractive) fallback when this
 * throws.
 */
@Injectable()
export class RagLlmClient {
  constructor(private readonly config: ConfigService) {}

  /** First configured provider wins; generation is opt-in via its API key. */
  private resolveProvider(): ProviderPlan | null {
    const deepseekKey = this.config.get<string>('DEEPSEEK_API_KEY')?.trim();
    if (deepseekKey) {
      return {
        name: 'deepseek',
        endpoint: `${DEEPSEEK_BASE_URL}/chat/completions`,
        model: DEEPSEEK_MODEL,
        apiKey: deepseekKey,
        timeoutMs: DEEPSEEK_TIMEOUT_MS,
      };
    }
    const longcatKey = this.config.get<string>('LONGCAT_API_KEY')?.trim();
    if (longcatKey) {
      return {
        name: 'longcat',
        endpoint: RAG_LLM_ENDPOINT,
        model: RAG_LLM_MODEL,
        apiKey: longcatKey,
        timeoutMs: RAG_LLM_TIMEOUT_MS,
      };
    }
    return null;
  }

  async complete(systemPrompt: string, userPrompt: string): Promise<string> {
    const provider = this.resolveProvider();
    if (!provider) throw new ServiceUnavailableException(UNAVAILABLE);
    try {
      const response = await fetch(provider.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: provider.model,
          max_tokens: RAG_LLM_MAX_TOKENS,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(provider.timeoutMs),
      });
      if (!response.ok) throw new Error('Provider request failed');
      const payload = await readJsonLimited(response);
      const content = getMessageContent(payload);
      if (content.length > MAX_OUTPUT_CHARS) throw new Error('Provider response exceeded limit');
      return content;
    } catch {
      throw new ServiceUnavailableException(UNAVAILABLE);
    }
  }
}

async function readJsonLimited(response: Response): Promise<unknown> {
  if (!response.body) throw new Error('Provider response had no body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > RAG_LLM_MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('Provider response exceeded limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

function getMessageContent(payload: unknown): string {
  if (!isRecord(payload) || !Array.isArray(payload['choices'])) throw new Error('Malformed provider response');
  const firstChoice: unknown = payload['choices'][0];
  if (!isRecord(firstChoice) || !isRecord(firstChoice['message'])) throw new Error('Malformed provider response');
  const content = firstChoice['message']['content'];
  if (typeof content !== 'string') throw new Error('Malformed provider response');
  return content;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
