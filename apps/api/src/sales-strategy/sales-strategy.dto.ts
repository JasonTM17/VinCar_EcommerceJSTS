import { BadRequestException } from '@nestjs/common';
import {
  DEFAULT_WINDOW_DAYS,
  MAX_WINDOW_DAYS,
  MIN_WINDOW_DAYS,
  SALES_STRATEGY_ERRORS,
} from './sales-strategy.constants';

function badRequest(message: string): never {
  throw new BadRequestException(message);
}

export function clampWindowDays(days: number): number {
  return Math.min(MAX_WINDOW_DAYS, Math.max(MIN_WINDOW_DAYS, Math.trunc(days)));
}

/**
 * Strict GET `days` parser: absent -> default 180; present must be a single
 * base-10 integer string (no sign/decimals/repeats/objects). Out-of-range
 * integers are clamped into 30..365; junk is 400 SALES_STRATEGY_DAYS_INVALID.
 */
export function parseStrategyDays(raw: unknown): number {
  if (raw === undefined) return DEFAULT_WINDOW_DAYS;
  if (typeof raw !== 'string') badRequest(SALES_STRATEGY_ERRORS.daysInvalid);
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) badRequest(SALES_STRATEGY_ERRORS.daysInvalid);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) badRequest(SALES_STRATEGY_ERRORS.daysInvalid);
  return clampWindowDays(parsed);
}

/** GET query object parser: only `days` is accepted. */
export function parseStrategyQuery(query: unknown): number {
  if (query === undefined || query === null) return DEFAULT_WINDOW_DAYS;
  if (typeof query !== 'object' || Array.isArray(query)) badRequest(SALES_STRATEGY_ERRORS.queryInvalid);
  const record = query as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== 'days') badRequest(SALES_STRATEGY_ERRORS.queryInvalid);
  }
  return parseStrategyDays(record.days);
}

/**
 * POST `/ai-brief` body parser: absent/{} -> default 180; `days` must be a
 * JSON integer number (not a string), clamped into 30..365. Extra keys,
 * non-object bodies, null, floats and junk are 400.
 */
export function parseAiBriefBody(raw: unknown): number {
  if (raw === undefined || raw === null) return DEFAULT_WINDOW_DAYS;
  if (typeof raw !== 'object' || Array.isArray(raw)) badRequest(SALES_STRATEGY_ERRORS.bodyInvalid);
  const record = raw as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key !== 'days') badRequest(SALES_STRATEGY_ERRORS.bodyInvalid);
  }
  if (record.days === undefined) return DEFAULT_WINDOW_DAYS;
  if (typeof record.days !== 'number' || !Number.isFinite(record.days) || !Number.isInteger(record.days)) {
    badRequest(SALES_STRATEGY_ERRORS.daysInvalid);
  }
  return clampWindowDays(record.days);
}
