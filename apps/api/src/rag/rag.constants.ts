/**
 * Bounded limits and knobs for the native RAG surface. Every env override is
 * clamped so a typo can never produce an unusable index or unbounded prompt.
 */

/** Hashed n-gram embedding width. 384 dims keeps collision noise low for a
 * corpus of a few hundred chunks while staying cheap to scan in-process. */
export const RAG_EMBEDDING_DIMS = 384;

/** Soft cap per chunk. Chunks pack whole sentences and only split mid-word
 * when a single sentence alone exceeds the cap. */
export const RAG_CHUNK_MAX_CHARS = 700;

/** Top-k retrieved chunks fed into the LLM prompt or extractive answer. */
export const RAG_TOP_K = clampInt(process.env.RAG_TOP_K, 1, 8, 4);

/** Hybrid score below this is treated as "no grounded answer available" and
 * the caller falls back to the deterministic rule engine. */
export const RAG_MIN_HYBRID_SCORE = 0.15;

/**
 * Stricter bar for the storefront chatbot to let RAG text replace the
 * rule-based reply when the rule plan already produced vehicle cards (price,
 * range, seats, comparisons). The admin assistant keeps using
 * RAG_MIN_HYBRID_SCORE.
 */
export const RAG_CHAT_OVERRIDE_SCORE = clampFloat(process.env.RAG_CHAT_OVERRIDE_SCORE, RAG_MIN_HYBRID_SCORE, 0.9, 0.30);

/** At most this many chunks from one document enter the final top-k, so a
 * single long page cannot monopolize the answer context. */
export const RAG_MAX_CHUNKS_PER_DOC = 2;

/** CMS lifecycle events reindex the touched page immediately; this TTL is the
 * safety net that also catches catalog and builtin-source drift. */
export const RAG_REINDEX_TTL_MS = clampInt(process.env.RAG_REINDEX_TTL_MS, 5_000, 600_000, 60_000);

/** Feature-flag keys. DB rows are the source of truth; env only bootstraps
 * the seeded initial value and acts as fallback before seeding. */
export const RAG_CHAT_FLAG = 'RAG_CHAT_ENABLED';
export const RAG_ASSISTANT_FLAG = 'RAG_ADMIN_ASSISTANT_ENABLED';
/** Buyer and seller consults. Separate from the admin assistant so a dealer never sees platform-wide figures. */
export const RAG_ROLE_CONSULT_FLAG = 'RAG_ROLE_CONSULT_ENABLED';

/** Flag reads are hot (one per chat message); a short cache keeps them cheap
 * while admin toggles still take effect within seconds. */
export const FLAG_CACHE_TTL_MS = 5_000;

/**
 * Primary RAG generation provider: DeepSeek's OpenAI-compatible endpoint.
 * Setting `DEEPSEEK_API_KEY` selects it; without any key the answers fall back
 * to deterministic extractive synthesis, so generation is always optional.
 * Base URL/model/timeout are env-tunable so a proxy or the reasoning model can
 * be swapped without a redeploy. The timeout stays inside the storefront's
 * 15s request budget.
 */
export const DEEPSEEK_BASE_URL = (process.env.DEEPSEEK_BASE_URL ?? 'https://api.deepseek.com').replace(/\/+$/, '');
export const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-chat';
export const DEEPSEEK_TIMEOUT_MS = clampInt(process.env.DEEPSEEK_TIMEOUT_MS, 3_000, 15_000, 12_000);

/** Legacy fallback provider (kept for existing deployments). */
export const RAG_LLM_ENDPOINT = 'https://api.longcat.chat/openai/v1/chat/completions';
export const RAG_LLM_MODEL = 'LongCat-2.5';
export const RAG_LLM_TIMEOUT_MS = 12_000;
export const RAG_LLM_MAX_TOKENS = 500;
export const RAG_LLM_MAX_RESPONSE_BYTES = 32_768;
export const RAG_MAX_PROMPT_CONTEXT_CHARS = 6_000;

/** Admin assistant consulting surface. */
export const MAX_CONSULT_QUESTION_LENGTH = 800;
/** Optional order selector on consult endpoints: bounded, URL/id-safe only. */
export const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
export const ASSISTANT_CONSULT_RATE_LIMIT = clampInt(process.env.ASSISTANT_RATE_LIMIT, 1, 60, 10);
export const ASSISTANT_HISTORY_TAKE = 20;

/** Snapshot window (days) for the assistant's bounded business aggregates. */
export const ASSISTANT_SNAPSHOT_DAYS = 30;

function clampInt(raw: string | undefined, min: number, max: number, fallback: number): number {
  // An empty/absent value means "unset", not 0 — it must keep the fallback,
  // while a present value is clamped so a typo can never disable a bound.
  if (raw === undefined || raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function clampFloat(raw: string | undefined, min: number, max: number, fallback: number): number {
  if (raw === undefined || raw === null || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
