import { RAG_MAX_PROMPT_CONTEXT_CHARS } from './rag.constants';
import type { RankedChunk } from './rag-rank';

export interface RagCitation {
  sourceType: string;
  sourceKey: string;
  title: string;
  href: string | null;
}

export interface KnowledgeContext {
  context: string;
  used: RankedChunk[];
  citations: RagCitation[];
  order: Map<string, number>;
}

const CITATION_GROUP_PATTERN = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

export function sourceId(source: { sourceType: string; sourceKey: string }): string {
  return `${source.sourceType}:${source.sourceKey}`;
}

/**
 * Packs ranked chunks within `RAG_MAX_PROMPT_CONTEXT_CHARS` and returns the
 * 1-based source numbering plus deduplicated citations limited to sources that
 * actually fit into the prompt budget.
 */
export function buildKnowledgeContext(ranked: readonly RankedChunk[]): KnowledgeContext {
  const seen = new Set<string>();
  const allCitations: RagCitation[] = [];
  for (const entry of ranked) {
    const { sourceType, sourceKey, title, href } = entry.chunk;
    const id = sourceId({ sourceType, sourceKey });
    if (seen.has(id)) continue;
    seen.add(id);
    allCitations.push({ sourceType, sourceKey, title, href });
  }
  const order = new Map(allCitations.map((citation, index) => [sourceId(citation), index + 1]));

  const lines: string[] = [];
  const used: RankedChunk[] = [];
  let usedChars = 0;
  for (const entry of ranked) {
    const chunk = entry.chunk;
    const label = `[${order.get(sourceId(chunk)) ?? 0}] ${chunk.title}`;
    const budget = RAG_MAX_PROMPT_CONTEXT_CHARS - usedChars - label.length - 4;
    if (budget <= 40) break;
    const content = chunk.content.slice(0, budget);
    usedChars += label.length + content.length + 4;
    used.push(entry);
    lines.push(`${label} — ${content}`);
  }

  const usedIds = new Set(used.map((entry) => sourceId(entry.chunk)));
  const citations = allCitations.filter((citation) => usedIds.has(sourceId(citation)));
  return { context: lines.join('\n'), used, citations, order };
}

/**
 * Filters `promptCitations` down to sources actually cited by `[n]` in the
 * LLM response and renumbers `[n]` sequentially in order of first appearance so
 * every `[k]` in the text always matches chip `k`, while out-of-range numbers
 * (e.g. `[99]`) are stripped cleanly.
 */
export function alignLlmCitations(
  rawContent: string,
  promptCitations: readonly RagCitation[],
): { content: string; citations: RagCitation[]; strippedAny: boolean } {
  const remap = new Map<number, number>();
  const citations: RagCitation[] = [];
  let strippedAny = false;

  const content = rawContent.replace(CITATION_GROUP_PATTERN, (_full, inner: string) => {
    const tokens = inner
      .split(',')
      .map((part) => Number.parseInt(part.trim(), 10));
    const kept: string[] = [];
    for (const num of tokens) {
      if (!Number.isSafeInteger(num) || num < 1 || num > promptCitations.length) {
        strippedAny = true;
        continue;
      }
      let mapped = remap.get(num);
      if (mapped === undefined) {
        mapped = citations.length + 1;
        remap.set(num, mapped);
        citations.push(promptCitations[num - 1]);
      }
      kept.push(`[${mapped}]`);
    }
    return kept.join('');
  });

  return {
    content: strippedAny ? tidySpaces(content) : content,
    citations,
    strippedAny,
  };
}

function tidySpaces(text: string): string {
  return text
    .replace(/ +([.,;:!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
}
