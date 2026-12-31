import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { INTERCEPTORS_METADATA } from '@nestjs/common/constants';
import { NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { AccessoriesController } from '../catalog/accessories.controller';
import { CmsPublicController } from '../cms/cms-public.controller';
import {
  CachePublic,
  CacheableResponse,
  formatPublicCacheControl,
  PublicCacheInterceptor,
  PUBLIC_CACHE_SECONDS,
} from './response-cache';

class DummyController {
  @CachePublic(45)
  handler() {
    return { ok: true };
  }

  plain() {
    return { ok: true };
  }
}

function makeResponse(initial: Record<string, string | string[] | number> = {}) {
  const headers = new Map<string, string | string[] | number>();
  for (const [name, value] of Object.entries(initial)) headers.set(name.toLowerCase(), value);
  const response: CacheableResponse = {
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    setHeader: jest.fn((name: string, value: string) => {
      headers.set(name.toLowerCase(), value);
      return response;
    }),
  };
  return { response, headers };
}

function makeContext(
  response: CacheableResponse,
  handler: (...args: unknown[]) => unknown = DummyController.prototype.handler,
): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => DummyController,
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ExecutionContext;
}

describe('PublicCacheInterceptor', () => {
  const reflector = new Reflector();
  const interceptor = new PublicCacheInterceptor(reflector);

  it('sets the exact public Cache-Control and Vary on a successful response', async () => {
    const { response, headers } = makeResponse({ 'X-Existing': 'keep-me' });
    const next: CallHandler = { handle: () => of({ data: [] }) };

    const result = await lastValueFrom(interceptor.intercept(makeContext(response), next));

    expect(result).toEqual({ data: [] });
    expect(headers.get('cache-control')).toBe(formatPublicCacheControl(45));
    expect(headers.get('cache-control')).toBe('public, max-age=45, stale-while-revalidate=90');
    expect(headers.get('vary')).toBe('Origin');
    expect(headers.get('x-existing')).toBe('keep-me');
  });

  it('appends Origin to an existing Vary without replacing it', async () => {
    const { response, headers } = makeResponse({ Vary: 'Accept-Encoding' });
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await lastValueFrom(interceptor.intercept(makeContext(response), next));

    expect(headers.get('vary')).toBe('Accept-Encoding, Origin');
  });

  it('does not duplicate or overwrite Vary when Origin is already present', async () => {
    const { response, headers } = makeResponse({ Vary: 'Accept-Encoding, origin' });
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await lastValueFrom(interceptor.intercept(makeContext(response), next));

    expect(headers.get('vary')).toBe('Accept-Encoding, origin');
  });

  it('preserves a pre-existing Cache-Control instead of weakening it', async () => {
    const { response, headers } = makeResponse({ 'Cache-Control': 'no-store' });
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await lastValueFrom(interceptor.intercept(makeContext(response), next));

    expect(headers.get('cache-control')).toBe('no-store');
  });

  it('does not set a public cache header when the handler throws NotFoundException', async () => {
    const { response, headers } = makeResponse({ 'X-Existing': 'keep-me' });
    const next: CallHandler = {
      handle: () => throwError(() => new NotFoundException('Page not found')),
    };

    await expect(lastValueFrom(interceptor.intercept(makeContext(response), next))).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(headers.get('cache-control')).toBeUndefined();
    expect(headers.get('vary')).toBeUndefined();
    expect(response.setHeader).not.toHaveBeenCalled();
    expect(headers.get('x-existing')).toBe('keep-me');
  });

  it('does not set a public cache header when the handler rejects with a generic error', async () => {
    const { response, headers } = makeResponse();
    const next: CallHandler = {
      handle: () => throwError(() => new Error('database down')),
    };

    await expect(lastValueFrom(interceptor.intercept(makeContext(response), next))).rejects.toThrow(
      'database down',
    );

    expect(headers.get('cache-control')).toBeUndefined();
    expect(headers.get('vary')).toBeUndefined();
    expect(response.setHeader).not.toHaveBeenCalled();
  });

  it('leaves handlers without @CachePublic metadata untouched', async () => {
    const { response, headers } = makeResponse();
    const next: CallHandler = { handle: () => of({ ok: true }) };

    await lastValueFrom(
      interceptor.intercept(makeContext(response, DummyController.prototype.plain), next),
    );

    expect(headers.get('cache-control')).toBeUndefined();
    expect(headers.get('vary')).toBeUndefined();
    expect(response.setHeader).not.toHaveBeenCalled();
  });

  it('attaches metadata and the interceptor via the decorator', () => {
    const handler = DummyController.prototype.handler;
    expect(reflector.get(PUBLIC_CACHE_SECONDS, handler)).toBe(45);
    expect(reflector.get(INTERCEPTORS_METADATA, handler)).toEqual([PublicCacheInterceptor]);
  });

  it('caches the public CMS read endpoints for 60 seconds', () => {
    for (const handler of [
      CmsPublicController.prototype.listPublished,
      CmsPublicController.prototype.getPublishedPage,
    ]) {
      expect(reflector.get(PUBLIC_CACHE_SECONDS, handler)).toBe(60);
      expect(reflector.get(INTERCEPTORS_METADATA, handler)).toEqual([PublicCacheInterceptor]);
    }
  });

  it('caches the public accessories aggregate for 60 seconds', () => {
    const handler = AccessoriesController.prototype.list;
    expect(reflector.get(PUBLIC_CACHE_SECONDS, handler)).toBe(60);
    expect(reflector.get(INTERCEPTORS_METADATA, handler)).toEqual([PublicCacheInterceptor]);
  });
});
