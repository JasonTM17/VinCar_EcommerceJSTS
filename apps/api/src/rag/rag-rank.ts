import { normalizeText } from '../chat/chat-nlu';
import { cosineSimilarity, embedText, type Embedding } from './rag-embedding';
import { RAG_MAX_CHUNKS_PER_DOC } from './rag.constants';

/** A cached chunk ready for ranking (embedding already L2-normalized). */
export interface RankableChunk {
  documentId: string;
  ordinal: number;
  content: string;
  embedding: number[];
  sourceType: string;
  sourceKey: string;
  title: string;
  href: string | null;
}

export interface RankedChunk {
  chunk: RankableChunk;
  /** 0.65 * semantic + 0.35 * lexical. */
  score: number;
  semantic: number;
  lexical: number;
}

export function queryTokens(text: string): string[] {
  return normalizeText(text).split(' ').filter(Boolean);
}

/** Token document frequency across the cached chunks (IDF input). */
export function buildDf(chunks: readonly RankableChunk[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const chunk of chunks) {
    for (const token of new Set(queryTokens(chunk.content))) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  return df;
}

/**
 * Hybrid retrieval: 0.65 * embedding cosine + 0.35 * IDF-weighted lexical
 * overlap. Lexical keeps exact names ("LV-Sport GT") from being drowned by long
 * paraphrases; embeddings cover the paraphrases. Ties break deterministically
 * by document id then ordinal, and one document contributes at most
 * `maxPerDoc` chunks so a single page cannot monopolize the context.
 */
export function rankChunks(
  query: string,
  chunks: readonly RankableChunk[],
  df: Map<string, number>,
  topK: number,
  maxPerDoc: number = RAG_MAX_CHUNKS_PER_DOC,
): RankedChunk[] {
  const tokens = new Set(queryTokens(query));
  if (tokens.size === 0 || chunks.length === 0 || topK <= 0) return [];

  const queryEmbedding = embedText(query);
  const idf = (token: string) => Math.log(1 + chunks.length / (1 + (df.get(token) ?? 0)));
  let maxLexical = 0;
  for (const token of tokens) maxLexical += idf(token);
  if (maxLexical <= 0) maxLexical = 1;

  const scored: RankedChunk[] = chunks.map((chunk) => {
    const chunkTokens = new Set(queryTokens(chunk.content));
    let lexicalRaw = 0;
    for (const token of tokens) {
      if (chunkTokens.has(token)) lexicalRaw += idf(token);
    }
    const semantic = Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding as Embedding));
    const lexical = lexicalRaw / maxLexical;
    return { chunk, semantic, lexical, score: 0.65 * semantic + 0.35 * lexical };
  });
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.chunk.documentId.localeCompare(b.chunk.documentId) ||
      a.chunk.ordinal - b.chunk.ordinal,
  );

  const perDocument = new Map<string, number>();
  const top: RankedChunk[] = [];
  for (const entry of scored) {
    if (top.length >= topK) break;
    const used = perDocument.get(entry.chunk.documentId) ?? 0;
    if (used >= maxPerDoc) continue;
    perDocument.set(entry.chunk.documentId, used + 1);
    top.push(entry);
  }
  return top;
}
