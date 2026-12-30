import { BadRequestException } from '@nestjs/common';

/**
 * Strict positive integer query param.
 *
 * Rejecting instead of clamping is deliberate: a caller that asks for
 * `page=abc` or `limit=500` must never believe it read a page that was silently
 * rewritten under it, and an operator paging through money rows must not land on
 * a different slice than the one they requested.
 *
 * `max` is the inclusive upper bound; `fallback` is used only when the param is
 * absent or blank (the documented default).
 */
export function parsePositiveInt(raw: string | undefined, name: string, fallback: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) throw new BadRequestException(`${name} không hợp lệ`);
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new BadRequestException(`${name} phải trong khoảng 1..${max}`);
  }
  return parsed;
}

/** Paging metadata shared by every admin list endpoint that reads a queue. */
export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
  hasNext: boolean;
  truncated: boolean;
}

export function buildPageMeta(page: number, limit: number, total: number): PageMeta {
  const pages = total === 0 ? 0 : Math.ceil(total / limit);
  const consumed = page * limit;
  return { page, limit, total, pages, hasNext: consumed < total, truncated: total > consumed };
}
