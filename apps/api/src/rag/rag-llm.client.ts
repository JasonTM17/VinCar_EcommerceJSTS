import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  RAG_LLM_ENDPOINT,
  RAG_LLM_MAX_RESPONSE_BYTES,
  RAG_LLM_MAX_TOKENS,
  RAG_LLM_MODEL,
  RAG_LLM_TIMEOUT_MS,
} from './rag.constants';

const UNAVAILABLE = 'AI generation is temporarily unavailable.';
const MAX_OUTPUT_CHARS = 4_000;

/**
 * OpenAI-compatible chat completion used by RAG generation. Reuses the
 * provider and key already proven by the recommendations module. Hardened the
 * same way: bounded max_tokens, bounded response bytes, hard timeout, and
 * upstream errors masked to one generic message. Callers must always have an
 * offline (extractive) fallback when this throws.
 */
@Injectable()
export class RagLlmClient {
  constructor(private readonly config: ConfigService) {}

  async complete(systemPrompt: string, userPrompt: string): Promise<string> {
    const apiKey = this.config.get<string>('LONGCAT_API_KEY');
    if (!apiKey?.trim()) throw new ServiceUnavailableException(UNAVAILABLE);
    try {
      const response = await fetch(RAG_LLM_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: RAG_LLM_MODEL,
          max_tokens: RAG_LLM_MAX_TOKENS,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(RAG_LLM_TIMEOUT_MS),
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
