import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(
  join(__dirname, '../../prisma/migrations/20261230180000_notification_preferences_test_drive_reminders/migration.sql'),
  'utf8',
);

describe('20261230180000_notification_preferences_test_drive_reminders migration', () => {
  it('adds the opt-in preference default OFF, watch pause flag, reminder timestamp and due-scan index', () => {
    expect(sql).toContain('ALTER TABLE "User" ADD COLUMN "priceAlertEmail" BOOLEAN NOT NULL DEFAULT false;');
    expect(sql).toContain('ALTER TABLE "PriceWatch" ADD COLUMN "paused" BOOLEAN NOT NULL DEFAULT false;');
    expect(sql).toContain('ALTER TABLE "TestDrive" ADD COLUMN "reminderSentAt" TIMESTAMP(3);');
    expect(sql).toContain(
      'CREATE INDEX "TestDrive_status_reminderSentAt_idx" ON "TestDrive"("status", "reminderSentAt");',
    );
  });

  it('stays additive with no destructive schema or data operation', () => {
    expect(sql).not.toMatch(/\bDROP\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/ALTER\s+COLUMN[\s\S]+(TYPE|SET\s+NOT\s+NULL)/i);
  });
});
