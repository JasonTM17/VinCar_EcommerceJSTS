/**
 * Bounded limits and contract constants for the admin sales-strategy report.
 *
 * All rate fields exposed by the API are fractions in 0..1 rounded to 4
 * decimals (the frontend formats them as percentages). Money fields are exact
 * integer VND decimal strings. Review statistics are computed over at most
 * REVIEW_CAP newest PUBLISHED reviews on PUBLISHED models, matching the review
 * psychology report so both admin surfaces can never disagree.
 */

export const DEFAULT_WINDOW_DAYS = 180;
export const MIN_WINDOW_DAYS = 30;
export const MAX_WINDOW_DAYS = 365;

/** Same review-row budget as ReviewsService.psychologyReport. */
export const REVIEW_CAP = 3_000;
/** Defensive bound over published catalog models. */
export const PUBLISHED_MODEL_CAP = 500;
/** Fixed comparison window for review trend counts. */
export const TREND_WINDOW_DAYS = 90;
export const MS_PER_DAY = 86_400_000;

/** Deterministic engine output bounds. */
export const MAX_RECOMMENDATIONS = 12;
export const MIN_RECOMMENDATIONS_TARGET = 6;

/** AI brief endpoint protection and provider bounds. */
export const AI_BRIEF_RATE_LIMIT = 10;
export const AI_BRIEF_TIMEOUT_MS = 12_000;
export const AI_BRIEF_MAX_TOKENS = 1_800;
export const AI_BRIEF_MAX_RESPONSE_BYTES = 64_000;
export const AI_BRIEF_MAX_OUTPUT_CHARS = 8_000;

export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
export const DEFAULT_LONGCAT_ENDPOINT = 'https://api.longcat.chat/openai/v1/chat/completions';
export const DEFAULT_LONGCAT_MODEL = 'LongCat-2.5';

export const SALES_STRATEGY_ERRORS = {
  daysInvalid: 'SALES_STRATEGY_DAYS_INVALID: days phải là số nguyên từ 30 đến 365.',
  queryInvalid: 'SALES_STRATEGY_QUERY_INVALID: truy vấn chỉ hỗ trợ tham số days.',
  bodyInvalid: 'SALES_STRATEGY_BODY_INVALID: body chỉ được chứa trường days (số nguyên).',
} as const;

/**
 * Internal admin routes that recommendation actions may link to. Every entry
 * is an existing admin page route; the engine only emits these paths.
 */
export const ALLOWED_ADMIN_ROUTES = [
  '/admin',
  '/admin/analytics',
  '/admin/assistant',
  '/admin/audit',
  '/admin/catalog',
  '/admin/chat-leads',
  '/admin/cms',
  '/admin/customers',
  '/admin/dealer-scorecard',
  '/admin/dealers',
  '/admin/feature-flags',
  '/admin/fees',
  '/admin/finance',
  '/admin/finance/owner',
  '/admin/inventory',
  '/admin/loyalty',
  '/admin/marketing',
  '/admin/marketing-pacing',
  '/admin/operations',
  '/admin/opportunities',
  '/admin/promotion-analytics',
  '/admin/referrals',
  '/admin/reviews',
  '/admin/sellers',
  '/admin/seo',
  '/admin/service',
  '/admin/test-drives',
  '/admin/trade-in',
  '/admin/waitlist',
] as const;

export type AllowedAdminRoute = (typeof ALLOWED_ADMIN_ROUTES)[number];
