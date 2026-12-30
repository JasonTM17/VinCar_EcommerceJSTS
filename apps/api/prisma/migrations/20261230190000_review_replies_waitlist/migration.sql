-- Additive only: admin replies on verified-purchase reviews and the demand-capture
-- waitlist queue. Existing review rows keep adminReply/adminRepliedAt NULL.
ALTER TABLE "VehicleReview" ADD COLUMN "adminReply" TEXT;
ALTER TABLE "VehicleReview" ADD COLUMN "adminRepliedAt" TIMESTAMP(3);

CREATE TABLE "WaitlistEntry" (
  "id" text PRIMARY KEY,
  "userId" text,
  "email" text NOT NULL,
  "name" text,
  "modelId" text NOT NULL,
  "trimId" text,
  "status" text NOT NULL DEFAULT 'WAITING',
  "notifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

ALTER TABLE "WaitlistEntry"
  ADD CONSTRAINT "WaitlistEntry_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WaitlistEntry"
  ADD CONSTRAINT "WaitlistEntry_modelId_fkey"
  FOREIGN KEY ("modelId") REFERENCES "VehicleModel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WaitlistEntry"
  ADD CONSTRAINT "WaitlistEntry_trimId_fkey"
  FOREIGN KEY ("trimId") REFERENCES "VehicleTrim"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "WaitlistEntry_status_createdAt_idx" ON "WaitlistEntry"("status", "createdAt");
CREATE INDEX "WaitlistEntry_modelId_status_idx" ON "WaitlistEntry"("modelId", "status");
CREATE INDEX "WaitlistEntry_email_modelId_idx" ON "WaitlistEntry"("email", "modelId");
CREATE INDEX "WaitlistEntry_userId_createdAt_idx" ON "WaitlistEntry"("userId", "createdAt");

-- Active demand dedupe backstop (null-trim aware): concurrent joins for the same
-- normalized email/model/trim can never create two WAITING/NOTIFIED rows. The
-- service catches the unique conflict and returns the winning row. Fulfilled and
-- cancelled history rows remain outside the predicate so a customer can rejoin.
CREATE UNIQUE INDEX "WaitlistEntry_active_dedupe_key"
  ON "WaitlistEntry" ("email", "modelId", COALESCE("trimId", ''))
  WHERE "status" IN ('WAITING', 'NOTIFIED');
