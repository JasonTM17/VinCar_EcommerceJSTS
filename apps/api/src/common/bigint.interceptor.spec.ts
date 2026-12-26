import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { BigIntInterceptor, convertBigInts } from './bigint.interceptor';

/**
 * The global BigInt interceptor is the only thing standing between Prisma's
 * BigInt money columns and `JSON.stringify`. A regression here either throws on
 * serialization (500 on every response carrying money) or silently drops
 * precision (a quote that is off by đồng). These specs pin the contract.
 */
describe('convertBigInts', () => {
  it('converts a top-level bigint money value to an exact decimal string', () => {
    expect(convertBigInts(10_405_000_000n)).toBe('10405000000');
    expect(convertBigInts(0n)).toBe('0');
    expect(convertBigInts(-1n)).toBe('-1');
  });

  it('keeps exactness above Number.MAX_SAFE_INTEGER', () => {
    const beyondFloat = 9_007_199_254_740_993n;
    expect(convertBigInts(beyondFloat)).toBe('9007199254740993');
    // The float path this defends against would lose the final digit.
    expect(String(Number(beyondFloat))).not.toBe('9007199254740993');
  });

  it('walks nested objects and arrays, including bigints inside arrays', () => {
    const payload = {
      totalVnd: 1_234_567_890n,
      order: { depositVnd: 123_456_789n, lines: [{ priceVnd: 999n }, { priceVnd: 1000n }] },
      emptyList: [] as bigint[],
    };
    expect(convertBigInts(payload)).toEqual({
      totalVnd: '1234567890',
      order: { depositVnd: '123456789', lines: [{ priceVnd: '999' }, { priceVnd: '1000' }] },
      emptyList: [],
    });
  });

  it('leaves Date instances untouched instead of flattening them to plain objects', () => {
    const createdAt = new Date('2026-12-26T00:00:00.000Z');
    const converted = convertBigInts({ createdAt, amountVnd: 5n }) as Record<string, unknown>;
    expect(converted.createdAt).toBe(createdAt);
    expect(converted.createdAt).toBeInstanceOf(Date);
    expect(converted.amountVnd).toBe('5');
  });

  it('passes primitives and nullish values through unchanged', () => {
    expect(convertBigInts(null)).toBeNull();
    expect(convertBigInts(undefined)).toBeUndefined();
    expect(convertBigInts('10')).toBe('10');
    expect(convertBigInts(42)).toBe(42);
    expect(convertBigInts(false)).toBe(false);
  });

  it('does not mutate the source object', () => {
    const source = { amountVnd: 7n, nested: { feeVnd: 3n } };
    convertBigInts(source);
    expect(source.amountVnd).toBe(7n);
    expect(source.nested.feeVnd).toBe(3n);
  });

  it('makes a money payload JSON-serializable with no precision loss', () => {
    const payload = { amountVnd: 9_007_199_254_740_993n, createdAt: new Date('2026-12-26T00:00:00.000Z') };
    expect(() => JSON.stringify(payload)).toThrow(TypeError);
    expect(JSON.parse(JSON.stringify(convertBigInts(payload)))).toEqual({
      amountVnd: '9007199254740993',
      createdAt: '2026-12-26T00:00:00.000Z',
    });
  });
});

describe('BigIntInterceptor', () => {
  it('maps the handler payload through convertBigInts', async () => {
    const interceptor = new BigIntInterceptor();
    const next = { handle: () => of({ totalVnd: 104_050_000n, status: 'PAID' }) } as unknown as CallHandler;
    const result = await lastValueFrom(
      interceptor.intercept({} as ExecutionContext, next),
    );
    expect(result).toEqual({ totalVnd: '104050000', status: 'PAID' });
  });
});
