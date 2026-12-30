import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const sql = readFileSync(join(__dirname, '../../prisma/migrations/20261205160000_vehicle_reviews/migration.sql'), 'utf8');
const repliesSql = readFileSync(
  join(__dirname, '../../prisma/migrations/20261230190000_review_replies_waitlist/migration.sql'),
  'utf8',
);

describe('20261205160000_vehicle_reviews migration', () => {
  it('creates the VehicleReview table with rating, text-content and moderation shapes', () => {
    expect(sql).toContain('CREATE TABLE "VehicleReview"');
    for (const fragment of [
      '"userId" TEXT NOT NULL',
      '"vehicleModelId" TEXT NOT NULL',
      '"rating" INTEGER NOT NULL',
      '"title" TEXT',
      '"body" TEXT NOT NULL',
      '"status" TEXT NOT NULL DEFAULT \'PUBLISHED\'',
      '"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP',
      '"updatedAt" TIMESTAMP(3) NOT NULL',
      'CONSTRAINT "VehicleReview_rating_check" CHECK ("rating" >= 1 AND "rating" <= 5)',
      'CONSTRAINT "VehicleReview_status_check" CHECK ("status" IN (\'PUBLISHED\', \'HIDDEN\'))',
    ]) {
      expect(sql).toContain(fragment);
    }
  });

  it('creates the one-review-per-buyer-model constraint, read indexes and foreign keys', () => {
    expect(sql).toContain('CREATE UNIQUE INDEX "VehicleReview_userId_vehicleModelId_key" ON "VehicleReview"("userId", "vehicleModelId");');
    expect(sql).toContain('CREATE INDEX "VehicleReview_vehicleModelId_status_createdAt_idx" ON "VehicleReview"("vehicleModelId", "status", "createdAt");');
    expect(sql).toContain('CREATE INDEX "VehicleReview_userId_createdAt_idx" ON "VehicleReview"("userId", "createdAt");');
    expect(sql).toContain('FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE');
    expect(sql).toContain('FOREIGN KEY ("vehicleModelId") REFERENCES "VehicleModel"("id") ON DELETE CASCADE ON UPDATE CASCADE');
  });

  it('stays additive: ALTERs only the new table and never rewrites or destroys existing data', () => {
    const alteredTables = [...sql.matchAll(/ALTER TABLE "([^"]+)"/g)].map((match) => match[1]);
    expect(alteredTables).toEqual(['VehicleReview', 'VehicleReview']);
    expect(sql).not.toMatch(/\b(DROP|TRUNCATE)\s+TABLE/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(sql).not.toMatch(/\bUPDATE\s+"/i);
  });
});

describe('20261230190000_review_replies_waitlist migration', () => {
  it('adds nullable adminReply/adminRepliedAt columns without touching existing review rows', () => {
    expect(repliesSql).toContain('ALTER TABLE "VehicleReview" ADD COLUMN "adminReply" TEXT;');
    expect(repliesSql).toContain('ALTER TABLE "VehicleReview" ADD COLUMN "adminRepliedAt" TIMESTAMP(3);');
    expect(repliesSql).not.toMatch(/\b(DROP|TRUNCATE)\s+TABLE/i);
    expect(repliesSql).not.toMatch(/\bDELETE\s+FROM/i);
    expect(repliesSql).not.toMatch(/\bUPDATE\s+"/i);
  });
});
