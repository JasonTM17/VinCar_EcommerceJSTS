-- AssistantConsult.history() orders globally by createdAt with no userId
-- predicate, and ChatMessage windowed reads filter on createdAt alone; the
-- existing composite indexes cannot serve those access patterns.
CREATE INDEX IF NOT EXISTS "AssistantConsult_createdAt_idx" ON "AssistantConsult"("createdAt");
CREATE INDEX IF NOT EXISTS "ChatMessage_createdAt_idx" ON "ChatMessage"("createdAt");
