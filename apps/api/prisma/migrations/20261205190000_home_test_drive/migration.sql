-- Home test-drive (lái thử tại nhà). Purely additive: one defaulted column and
-- four nullable columns on the existing TestDrive table. No existing column is
-- altered, dropped, or rewritten, and no row is backfilled beyond the
-- PostgreSQL-fast default (AT_DEALER) which existing rows already match
-- semantically: every legacy booking is a showroom visit.
ALTER TABLE "TestDrive" ADD COLUMN "deliveryMode" TEXT NOT NULL DEFAULT 'AT_DEALER';
ALTER TABLE "TestDrive" ADD COLUMN "homeAddress" TEXT;
ALTER TABLE "TestDrive" ADD COLUMN "homeWard" TEXT;
ALTER TABLE "TestDrive" ADD COLUMN "homeDistrict" TEXT;
ALTER TABLE "TestDrive" ADD COLUMN "homeCity" TEXT;
