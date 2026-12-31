import {
  applyDecorators,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  SetMetadata,
  UseInterceptors,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export const PUBLIC_CACHE_SECONDS = 'autonova:public-cache-seconds';

/** Minimal Express-style response surface needed to set cache headers. */
export interface CacheableResponse {
  setHeader(name: string, value: string): unknown;
  getHeader?(name: string): string | string[] | number | undefined;
}

/**
 * Public response caching for read-only endpoints that only ever serve
 * published, non-user-specific data.
 *
 * The header is written inside the RxJS `map` callback, which Nest only runs
 * when the route handler resolves successfully. A thrown NotFoundException /
 * BadRequestException / unknown error errors the observable before `map`, so
 * the exception filter's 404/400/500 response never inherits a public cache
 * header. Existing headers (security headers, CORS `Vary`, etc.) are preserved;
 * an existing Cache-Control is never overwritten or weakened.
 */
@Injectable()
export class PublicCacheInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const requested = this.reflector.getAllAndOverride<number | undefined>(PUBLIC_CACHE_SECONDS, [
      context.getHandler(),
      context.getClass(),
    ]);
    const seconds = normalizeSeconds(requested);
    if (seconds === null || context.getType() !== 'http') return next.handle();

    return next.handle().pipe(
      map((data) => {
        const response = context.switchToHttp().getResponse<CacheableResponse>();
        applyPublicCacheHeaders(response, seconds);
        return data;
      }),
    );
  }
}

/**
 * Marks a public GET handler cacheable for `seconds`.
 * Emits `Cache-Control: public, max-age=<seconds>, stale-while-revalidate=<2*seconds>`
 * on successful responses and appends `Origin` to `Vary` when missing.
 */
export function CachePublic(seconds: number) {
  return applyDecorators(
    SetMetadata(PUBLIC_CACHE_SECONDS, seconds),
    UseInterceptors(PublicCacheInterceptor),
  );
}

export function formatPublicCacheControl(seconds: number): string {
  return `public, max-age=${seconds}, stale-while-revalidate=${seconds * 2}`;
}

function normalizeSeconds(seconds: number | undefined): number | null {
  if (seconds === undefined || !Number.isFinite(seconds)) return null;
  const floored = Math.floor(seconds);
  return floored < 0 ? null : floored;
}

function applyPublicCacheHeaders(response: CacheableResponse, seconds: number): void {
  const existingCacheControl = readHeader(response, 'cache-control');
  if (existingCacheControl === undefined || existingCacheControl === '') {
    response.setHeader('Cache-Control', formatPublicCacheControl(seconds));
  }
  appendVary(response, 'Origin');
}

function readHeader(response: CacheableResponse, name: string): string | string[] | number | undefined {
  if (typeof response.getHeader !== 'function') return undefined;
  return response.getHeader(name);
}

function appendVary(response: CacheableResponse, token: string): void {
  const existing = readHeader(response, 'vary');
  const values = Array.isArray(existing)
    ? existing
    : existing === undefined || existing === null || existing === ''
      ? []
      : String(existing).split(',');

  const tokens = values.map((value) => value.trim()).filter(Boolean);
  const lowered = tokens.map((value) => value.toLowerCase());
  if (lowered.includes('*') || lowered.includes(token.toLowerCase())) return;

  const next = [...tokens, token].join(', ');
  response.setHeader('Vary', next);
}
