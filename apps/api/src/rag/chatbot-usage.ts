export type UsageMessage = {
  sessionId: string;
  role: string;
  metadata?: unknown;
  createdAt: Date;
};

export type UsageConsult = {
  mode: string;
  createdAt: Date;
};

/** Counts and rates only. No message text, email, or customer identity. */
export type ChatbotUsage = {
  sessionsTouched: number;
  userQuestions: number;
  ruleBasedReplies: number;
  groundedReplies: number;
  groundedLlmReplies: number;
  groundedExtractiveReplies: number;
  groundedWithCitation: number;
  consultsLlm: number;
  consultsExtractive: number;
  /** Grounded replies / assistant replies. Null when there are no assistant replies. */
  groundedRate: number | null;
  /** Grounded replies with at least one citation / grounded replies. Null when none are grounded. */
  citationRate: number | null;
};

function inWindow(createdAt: Date, since: Date): boolean {
  return createdAt.getTime() >= since.getTime();
}

function rate(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part / whole) * 10_000) / 10_000;
}

function metadataRecord(metadata: unknown): { mode?: unknown; ragMode?: unknown; citations?: unknown } | null {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return null;
  return metadata as { mode?: unknown; ragMode?: unknown; citations?: unknown };
}

/**
 * Fixed-window chatbot/RAG usage from persisted chat messages and admin
 * consults. A message with no `mode` is rule-based. Grounded means
 * `metadata.mode === 'rag'`. Rows outside the window do not change the counts.
 */
export function chatbotUsageAggregate(
  messages: readonly UsageMessage[],
  consults: readonly UsageConsult[],
  since: Date,
): ChatbotUsage {
  const sessions = new Set<string>();
  let userQuestions = 0;
  let ruleBasedReplies = 0;
  let groundedReplies = 0;
  let groundedLlmReplies = 0;
  let groundedExtractiveReplies = 0;
  let groundedWithCitation = 0;

  for (const message of messages) {
    if (!inWindow(message.createdAt, since)) continue;
    sessions.add(message.sessionId);
    if (message.role === 'USER') {
      userQuestions += 1;
      continue;
    }
    if (message.role !== 'ASSISTANT') continue;
    const meta = metadataRecord(message.metadata);
    if (meta?.mode !== 'rag') {
      ruleBasedReplies += 1;
      continue;
    }
    groundedReplies += 1;
    if (meta.ragMode === 'llm') groundedLlmReplies += 1;
    else if (meta.ragMode === 'extractive') groundedExtractiveReplies += 1;
    if (Array.isArray(meta.citations) && meta.citations.length > 0) groundedWithCitation += 1;
  }

  let consultsLlm = 0;
  let consultsExtractive = 0;
  for (const consult of consults) {
    if (!inWindow(consult.createdAt, since)) continue;
    if (consult.mode === 'llm') consultsLlm += 1;
    else if (consult.mode === 'extractive') consultsExtractive += 1;
  }

  return {
    sessionsTouched: sessions.size,
    userQuestions,
    ruleBasedReplies,
    groundedReplies,
    groundedLlmReplies,
    groundedExtractiveReplies,
    groundedWithCitation,
    consultsLlm,
    consultsExtractive,
    groundedRate: rate(groundedReplies, ruleBasedReplies + groundedReplies),
    citationRate: rate(groundedWithCitation, groundedReplies),
  };
}
