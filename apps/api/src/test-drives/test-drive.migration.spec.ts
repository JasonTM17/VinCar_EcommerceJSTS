import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205190000_home_test_drive/migration.sql'), 'utf8');

describe('20261205190000_home_test_drive migration', () => {
  it('adds the delivery-mode column with the AT_DEALER default every legacy row matches', () => {
    expect(sql).toContain('ALTER TABLE "TestDrive" ADD COLUMN "deliveryMode" TEXT NOT NULL DEFAULT \'AT_DEALER\';');
  });

  it('adds the four home-address columns as nullable text', () => {
    for (const fragment of [
      'ALTER TABLE "TestDrive" ADD COLUMN "homeAddress" TEXT;',
      'ALTER TABLE "TestDrive" ADD COLUMN "homeWard" TEXT;',
      'ALTER TABLE "TestDrive" ADD COLUMN "homeDistrict" TEXT;',
      'ALTER TABLE "TestDrive" ADD COLUMN "homeCity" TEXT;',
    ]) {
      expect(sql).toContain(fragment);
    }
  });

  it('stays additive: only ADD COLUMN on TestDrive, never rewrites or destructures existing data', () => {
    const alteredTables = [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((match) => match[1]);
    expect(alteredTables).toEqual(['TestDrive', 'TestDrive', 'TestDrive', 'TestDrive', 'TestDrive']);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\s+TABLE/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
    expect(sql).not.toMatch(/DROP COLUMN/i);
    expect(sql).not.toMatch(/SET NOT NULL/i);
  });
});
