import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205150000_trade_in/migration.sql'), 'utf8');

describe('20261205150000_trade_in migration', () => {
  it('creates the TradeInRequest table with the schema money/status/photo shapes', () => {
    expect(sql).toContain('CREATE TABLE "TradeInRequest"');
    for (const fragment of [
      '"userId" TEXT NOT NULL',
      '"dealerId" TEXT',
      '"mileageKm" INTEGER NOT NULL',
      '"photos" JSONB NOT NULL',
      '"status" TEXT NOT NULL DEFAULT \'SUBMITTED\'',
      '"offerVnd" BIGINT',
      '"offerNote" TEXT',
      '"rejectionReason" TEXT',
      '"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP',
      '"updatedAt" TIMESTAMP(3) NOT NULL',
    ]) {
      expect(sql).toContain(fragment);
    }
  });

  it('creates the owner, staff queue, and status indexes plus foreign keys', () => {
    expect(sql).toContain('CREATE INDEX "TradeInRequest_userId_createdAt_idx" ON "TradeInRequest"("userId", "createdAt");');
    expect(sql).toContain('CREATE INDEX "TradeInRequest_dealerId_status_createdAt_idx" ON "TradeInRequest"("dealerId", "status", "createdAt");');
    expect(sql).toContain('CREATE INDEX "TradeInRequest_status_createdAt_idx" ON "TradeInRequest"("status", "createdAt");');
    expect(sql).toContain('FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE');
    expect(sql).toContain('FOREIGN KEY ("dealerId") REFERENCES "Dealer"("id") ON DELETE RESTRICT ON UPDATE CASCADE');
  });

  it('stays additive: ALTERs only the new table and never rewrites or destructures existing data', () => {
    const alteredTables = [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((match) => match[1]);
    expect(alteredTables).toEqual(['TradeInRequest', 'TradeInRequest']);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\s+TABLE/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
  });
});
