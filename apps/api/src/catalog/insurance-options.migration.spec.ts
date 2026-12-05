import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205170000_insurance_options/migration.sql'), 'utf8');

describe('20261205170000_insurance_options migration', () => {
  it('adds only the TrimOption category classifier and lookup index', () => {
    expect(sql).toContain('ALTER TABLE "TrimOption" ADD COLUMN "category" TEXT NOT NULL DEFAULT \'ACCESSORY\';');
    expect(sql).toContain('CREATE INDEX "TrimOption_trimId_category_idx" ON "TrimOption"("trimId", "category");');
    expect(sql).not.toContain('CREATE TABLE');
  });

  it('stays additive: no destructive or data-mutating statements', () => {
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\s+TABLE/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
    expect(sql).not.toMatch(/ALTER COLUMN .*TYPE/i);
  });
});
