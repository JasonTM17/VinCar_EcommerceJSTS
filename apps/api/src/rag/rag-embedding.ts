import { normalizeText } from '../chat/chat-nlu';
import { RAG_EMBEDDING_DIMS } from './rag.constants';

/**
 * Deterministic hashed n-gram embeddings — the "native" retrieval model. No
 * external embedding service, no network, byte-stable across processes and
 * runs, so stored vectors stay valid across restarts and tests stay offline.
 * Diacritic folding happens inside normalizeText (shared with the chat NLU)
 * so "bảo hành" and "bao hanh" produce the same features.
 */

/** L2-normalized float vector; the zero vector is the empty-text result. */
export type Embedding = number[];

/** FNV-1a 32-bit: deterministic, allocation-free per step. */
export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Per-feature-kind weights: bigrams (phrase evidence) outrank unigrams;
 * char n-grams only add typo/compounding robustness, so they are weakest. */
const KIND_WEIGHTS: Record<string, number> = { w: 1, b: 1.5, c: 0.5 };
const CHAR_GRAM_SIZES = [3, 4, 5] as const;

/**
 * Vietnamese question-frame and pure function words (diacritic-folded):
 * "thế nào", "như thế nào", "bao lâu/nhiêu/mấy", "sao", "gì" plus the
 * auxiliaries "có/không/được/bị/thì/là/của/và/hoặc". They carry the grammar
 * of a question, never its topic, so a query embedding built with them lights
 * up every chunk that happens to contain "thế"/"nào" — measured shared
 * features w:the/w:nao put "thời tiết hôm nay thế nào" at ~0.25 hybrid
 * against the warranty page, and the leftover auxiliaries dilute the lexical
 * denominator of thin genuine questions ("pin có bị chai không").
 * Filtering is QUERY-SIDE ONLY: chunk embeddings keep every feature, stored
 * vectors stay valid, and the cosine simply never rewards frame-word overlap.
 * Unigrams (and their char n-grams) are dropped, but bigrams survive whenever
 * at least one side is a content word — "bao" is noise alone yet "bao|hanh"
 * is the golden warranty bigram, and "cua|hang" survives even though "của"
 * is a function word. Deliberately NOT in this list: "vay" (loan), "cho"
 * (chỗ/seats), "tam" (tầm/range), "sac" (charging), "pin", "coc" — all
 * domain terms or fold-ambiguous with one.
 *
 * "bao" was removed from this list: it is the first syllable of too many
 * domain terms ("bảo hiểm" insurance, "bảo hành" warranty, "bảo dưỡng"
 * maintenance, "bảo trì" upkeep). Filtering it broke retrieval for every
 * insurance/warranty question — the surviving "hiem"/"hanh" unigram alone
 * scored below the confidence bar. "bao nhiêu" (how much) stays noise-free
 * because "nhiêu" remains filtered.
 */
export const RETRIEVAL_FRAME_WORDS: ReadonlySet<string> = new Set([
  'bi',
  'co',
  'cua',
  'duoc',
  'gi',
  'hoac',
  'khong',
  'la',
  'lau',
  'may',
  'nao',
  'nhieu',
  'nhu',
  'sao',
  'the',
  'thi',
  'va',
]);

function tokens(text: string): string[] {
  return normalizeText(text).split(' ').filter(Boolean);
}

function bump(sink: Map<string, number>, feature: string): void {
  sink.set(feature, (sink.get(feature) ?? 0) + 1);
}

/** Emits feature strings: word unigrams/bigrams plus char n-grams inside
 * tokens of length >= 4 (covers "baohanh" vs "bao hanh" and small typos).
 * With `frameWords` (query side), frame-word unigram/char-gram features and
 * frame-only bigrams are skipped; mixed bigrams are kept. */
function emitFeatures(text: string, sink: Map<string, number>, frameWords?: ReadonlySet<string>): void {
  const words = tokens(text);
  for (const word of words) {
    if (!frameWords?.has(word)) {
      bump(sink, `w:${word}`);
      if (word.length >= 4) {
        for (const size of CHAR_GRAM_SIZES) {
          for (let start = 0; start + size <= word.length; start += 1) {
            bump(sink, `c:${word.slice(start, start + size)}`);
          }
        }
      }
    }
  }
  for (let index = 1; index < words.length; index += 1) {
    if (frameWords?.has(words[index - 1]) && frameWords?.has(words[index])) continue;
    bump(sink, `b:${words[index - 1]}|${words[index]}`);
  }
}

/** Embeds text into `dims` dims; term evidence is damped sublinearly so one
 * keyword-dense chunk cannot drown out the overall query direction. Pass
 * `frameWords` only for retrieval queries, never for indexed chunks. */
export function embedText(text: string, dims: number = RAG_EMBEDDING_DIMS, frameWords?: ReadonlySet<string>): Embedding {
  const counts = new Map<string, number>();
  emitFeatures(text, counts, frameWords);
  const vector = new Float64Array(dims);
  for (const [feature, count] of counts) {
    const kindWeight = KIND_WEIGHTS[feature[0]] ?? 0.5;
    const slot = fnv1a(feature) % dims;
    vector[slot] += kindWeight * (1 + Math.log(count));
  }
  let squaredNorm = 0;
  for (let index = 0; index < dims; index += 1) squaredNorm += vector[index] * vector[index];
  const norm = Math.sqrt(squaredNorm);
  const embedding: Embedding = new Array<number>(dims);
  for (let index = 0; index < dims; index += 1) {
    embedding[index] = norm > 0 ? vector[index] / norm : 0;
  }
  return embedding;
}

/** Dot product of stored (already unit-length) vectors, clamped against
 * floating-point drift introduced by the JSON round-trip in Postgres. */
export function cosineSimilarity(a: Embedding, b: Embedding): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  for (let index = 0; index < length; index += 1) dot += a[index] * b[index];
  return Math.max(-1, Math.min(1, dot));
}
