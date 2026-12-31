import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AI_BRIEF_MAX_OUTPUT_CHARS,
  AI_BRIEF_MAX_RESPONSE_BYTES,
  AI_BRIEF_MAX_TOKENS,
  AI_BRIEF_TIMEOUT_MS,
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_LONGCAT_ENDPOINT,
  DEFAULT_LONGCAT_MODEL,
} from './sales-strategy.constants';

export interface SalesStrategyAiProvider {
  name: 'deepseek' | 'longcat';
  endpoint: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
}

export interface SalesStrategyAiCompletion {
  content: string;
  model: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readJsonLimited(response: Response, maxBytes: number): Promise<unknown> {
  if (!response.body) throw new Error('Provider response had no body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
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

/**
 * OpenAI-compatible chat completion client for the sales-strategy brief.
 * DeepSeek is preferred when DEEPSEEK_API_KEY is set; LongCat remains a
 * fallback. Every failure (no key, HTTP error, timeout, malformed body, size
 * cap) returns null so the service always has a deterministic brief fallback.
 * API keys are never logged or returned.
 */
@Injectable()
export class SalesStrategyAiClient {
  constructor(private readonly config: ConfigService) {}

  resolveProvider(): SalesStrategyAiProvider | null {
    const deepseekKey = this.config.get<string>('DEEPSEEK_API_KEY')?.trim();
    if (deepseekKey) {
      const base = (
        this.config.get<string>('DEEPSEEK_BASE_URL')?.trim() || DEFAULT_DEEPSEEK_BASE_URL
      ).replace(/\/+$/, '');
      const model = this.config.get<string>('DEEPSEEK_MODEL')?.trim() || DEFAULT_DEEPSEEK_MODEL;
      return {
        name: 'deepseek',
        endpoint: `${base}/chat/completions`,
        model,
        apiKey: deepseekKey,
        timeoutMs: AI_BRIEF_TIMEOUT_MS,
      };
    }
    const longcatKey = this.config.get<string>('LONGCAT_API_KEY')?.trim();
    if (longcatKey) {
      return {
        name: 'longcat',
        endpoint: DEFAULT_LONGCAT_ENDPOINT,
        model: DEFAULT_LONGCAT_MODEL,
        apiKey: longcatKey,
        timeoutMs: AI_BRIEF_TIMEOUT_MS,
      };
    }
    return null;
  }

  async completeJson(systemPrompt: string, userPrompt: string): Promise<SalesStrategyAiCompletion | null> {
    const provider = this.resolveProvider();
    if (!provider) return null;
    try {
      const response = await fetch(provider.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: provider.model,
          max_tokens: AI_BRIEF_MAX_TOKENS,
          temperature: 0.2,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(provider.timeoutMs),
      });
      if (!response.ok) return null;
      const payload = await readJsonLimited(response, AI_BRIEF_MAX_RESPONSE_BYTES);
      const content = getMessageContent(payload);
      if (!content || content.length > AI_BRIEF_MAX_OUTPUT_CHARS) return null;
      return { content, model: provider.model };
    } catch {
      return null;
    }
  }
}
