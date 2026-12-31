-- Additive indexes for admin review, audit, and analytics/marketing queries:
--   * GET /admin/reviews/psychology and the RAG review digest filter
--     VehicleReview.status=PUBLISHED and read newest-first; the admin review
--     list also filters by status in the same order.
--   * GET /admin/reviews (default, unfiltered) orders all reviews by createdAt DESC.
--   * Admin analytics series and marketing pacing scan MarketingEvent by a
--     createdAt window without a campaign/type prefix.
--   * GET /admin/audit-logs?action=... filters AuditLog by action exact
--     equality, orders newest-first, and counts the filtered total.
CREATE INDEX "VehicleReview_status_createdAt_idx" ON "VehicleReview"("status", "createdAt");
CREATE INDEX "VehicleReview_createdAt_idx" ON "VehicleReview"("createdAt");
CREATE INDEX "MarketingEvent_createdAt_idx" ON "MarketingEvent"("createdAt");
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");
