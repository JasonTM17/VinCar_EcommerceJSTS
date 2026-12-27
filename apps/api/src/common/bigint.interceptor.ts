import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/**
 * Prisma returns BigInt for money columns and Decimal for fractional metrics
 * (e.g. batteryKwh). JSON.stringify cannot serialize BigInt, and flattening
 * Prisma.Decimal with Object.entries corrupts it into `{ s, e, d }`.
 * Money stays exact: BigInt/Decimal -> decimal string, never floating point.
 */
export function convertBigInts(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(convertBigInts);
  if (value !== null && typeof value === 'object') {
    if (Prisma.Decimal.isDecimal(value)) return value.toString();
    if (value instanceof Date || value instanceof Uint8Array || Buffer.isBuffer(value)) return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, convertBigInts(entry)]),
    );
  }
  return value;
}

@Injectable()
export class BigIntInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data) => convertBigInts(data)));
  }
}
