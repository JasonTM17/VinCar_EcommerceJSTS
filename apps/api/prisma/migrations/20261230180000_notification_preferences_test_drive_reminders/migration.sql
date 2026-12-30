-- Additive only: explicit price-alert email opt-in (default OFF) and the
-- test-drive reminder claim timestamp + due-scan index.
ALTER TABLE "User" ADD COLUMN "priceAlertEmail" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PriceWatch" ADD COLUMN "paused" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TestDrive" ADD COLUMN "reminderSentAt" TIMESTAMP(3);
CREATE INDEX "TestDrive_status_reminderSentAt_idx" ON "TestDrive"("status", "reminderSentAt");
