import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205180000_notifications/migration.sql'), 'utf8');

describe('20261205180000_notifications migration', () => {
  it('adds href/readAt, the owner foreign key, and the inbox indexes', () => {
    expect(sql).toContain('ALTER TABLE "Notification" ADD COLUMN "href" TEXT;');
    expect(sql).toContain('ALTER TABLE "Notification" ADD COLUMN "readAt" TIMESTAMP(3);');
    expect(sql).toContain('CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");');
    expect(sql).toContain('CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");');
    expect(sql).toContain('FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE');
  });

  it('stays additive with no destructive schema or data operation', () => {
    expect(sql).not.toMatch(/\bDROP\b/i);
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/ALTER\s+COLUMN[\s\S]+(TYPE|SET\s+NOT\s+NULL)/i);
  });
});
