-- Additive: optional birthday for opt-in birthday offers, first-party email
-- engagement events, and an outbox filter index for the admin email center.
ALTER TABLE "User" ADD COLUMN "dateOfBirth" TIMESTAMP(3);

CREATE TABLE "EmailEngagementEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "targetUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailEngagementEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmailEngagementEvent_eventType_createdAt_idx" ON "EmailEngagementEvent"("eventType", "createdAt");
CREATE INDEX "EmailEngagementEvent_eventId_kind_idx" ON "EmailEngagementEvent"("eventId", "kind");
CREATE INDEX "EmailEngagementEvent_createdAt_idx" ON "EmailEngagementEvent"("createdAt");
CREATE INDEX "OutboxEvent_type_status_createdAt_idx" ON "OutboxEvent"("type", "status", "createdAt");
