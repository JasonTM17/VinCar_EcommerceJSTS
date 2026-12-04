-- The two admin audit-log reads order globally by createdAt with no filter;
-- the existing (actorId, createdAt) index cannot serve that ordering.
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
