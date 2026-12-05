-- Customer notification inbox expansion. The legacy Notification table already
-- exists with nullable userId and a boolean read flag, so this migration only
-- adds columns, indexes, and the owner foreign key; every legacy column and row
-- remains physically present. The foreign key is added NOT VALID so pre-existing
-- operational rows cannot make the deploy fail, while PostgreSQL still enforces
-- it for rows written after this migration.

ALTER TABLE "Notification" ADD COLUMN "href" TEXT;
ALTER TABLE "Notification" ADD COLUMN "readAt" TIMESTAMP(3);

-- Preserve the visible read state of legacy rows. The boolean did not store the
-- read instant, so creation time is the only non-destructive timestamp available.
UPDATE "Notification" SET "readAt" = "createdAt" WHERE "read" = true AND "readAt" IS NULL;

CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
