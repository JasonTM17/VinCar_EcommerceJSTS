import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(__dirname, '../../prisma/migrations/20261231150000_email_center/migration.sql'),
  'utf8',
);

describe('20261231150000_email_center migration', () => {
  it('adds the optional birthday column, engagement events table and outbox filter index', () => {
    expect(sql).toContain('ALTER TABLE "User" ADD COLUMN "dateOfBirth" TIMESTAMP(3);');
    expect(sql).toContain('CREATE TABLE "EmailEngagementEvent"');
    expect(sql).toContain('CREATE INDEX "EmailEngagementEvent_eventType_createdAt_idx"');
    expect(sql).toContain('CREATE INDEX "EmailEngagementEvent_eventId_kind_idx"');
    expect(sql).toContain('CREATE INDEX "EmailEngagementEvent_createdAt_idx"');
    expect(sql).toContain('CREATE INDEX "OutboxEvent_type_status_createdAt_idx"');
  });

  it('stays additive with no destructive schema or data operation', () => {
    expect(sql).not.toMatch(/\bDROP\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/ALTER\s+COLUMN[\s\S]+(TYPE|SET\s+NOT\s+NULL)/i);
  });
});
