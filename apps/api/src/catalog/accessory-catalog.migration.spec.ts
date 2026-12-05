import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205200000_accessory_catalog/migration.sql'), 'utf8');

describe('20261205200000_accessory_catalog migration', () => {
  it('adds only nullable storefront description and image columns to TrimOption', () => {
    expect(sql).toContain('ALTER TABLE "TrimOption" ADD COLUMN "description" TEXT;');
    expect(sql).toContain('ALTER TABLE "TrimOption" ADD COLUMN "imageUrl" TEXT;');
    expect(sql).not.toContain('CREATE TABLE');
    expect(sql).not.toContain('NOT NULL');
  });

  it('stays additive: no destructive, retyping or data-mutating statements', () => {
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\s+TABLE/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
    expect(sql).not.toMatch(/ALTER COLUMN .*TYPE/i);
  });
});
