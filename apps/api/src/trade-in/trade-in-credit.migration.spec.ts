import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205210000_trade_in_credit/migration.sql'), 'utf8');

describe('20261205210000_trade_in_credit migration', () => {
  it('adds nullable consumption and historical order-credit columns', () => {
    expect(sql).toContain('ALTER TABLE "TradeInRequest" ADD COLUMN "appliedOrderId" TEXT;');
    expect(sql).toContain('ALTER TABLE "TradeInRequest" ADD COLUMN "appliedAt" TIMESTAMP(3);');
    expect(sql).toContain('ALTER TABLE "Order" ADD COLUMN "tradeInCreditVnd" BIGINT;');
    expect(sql).toContain('ALTER TABLE "Order" ADD COLUMN "tradeInRequestId" TEXT;');
  });

  it('creates the one-active-order uniqueness, lookup index, and both foreign keys', () => {
    expect(sql).toContain('CREATE UNIQUE INDEX "TradeInRequest_appliedOrderId_key" ON "TradeInRequest"("appliedOrderId");');
    expect(sql).toContain('CREATE INDEX "Order_tradeInRequestId_idx" ON "Order"("tradeInRequestId");');
    expect(sql).toContain('FOREIGN KEY ("tradeInRequestId") REFERENCES "TradeInRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE');
    expect(sql).toContain('FOREIGN KEY ("appliedOrderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE');
  });

  it('encodes null-pair and positive-money invariants as database CHECK constraints', () => {
    expect(sql).toContain('ADD CONSTRAINT "TradeInRequest_applied_credit_pair_check"');
    expect(sql).toContain('ADD CONSTRAINT "Order_tradeInCreditVnd_positive_check"');
    expect(sql).toContain('CHECK ("tradeInCreditVnd" IS NULL OR "tradeInCreditVnd" > 0);');
    expect(sql).toContain('ADD CONSTRAINT "Order_trade_in_credit_pair_check"');
  });

  it('is additive only: no drops, deletes, updates, or destructive rewrites', () => {
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|INDEX|CONSTRAINT)\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
  });
});
