-- Additive hot-path indexes for order cancellation/expiry deletes, cross-dealer
-- ops dashboards, finance reporting, customer insights, and admin listings.

CREATE INDEX IF NOT EXISTS "User_role_createdAt_idx" ON "User"("role", "createdAt");
CREATE INDEX IF NOT EXISTS "User_dealerId_idx" ON "User"("dealerId");

CREATE INDEX IF NOT EXISTS "TestDrive_createdAt_idx" ON "TestDrive"("createdAt");
CREATE INDEX IF NOT EXISTS "TestDrive_status_createdAt_idx" ON "TestDrive"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "ServiceAppointment_scheduledAt_idx" ON "ServiceAppointment"("scheduledAt");
CREATE INDEX IF NOT EXISTS "ServiceAppointment_status_scheduledAt_idx" ON "ServiceAppointment"("status", "scheduledAt");

CREATE INDEX IF NOT EXISTS "Quote_createdAt_idx" ON "Quote"("createdAt");

CREATE INDEX IF NOT EXISTS "Order_quoteId_idx" ON "Order"("quoteId");

CREATE INDEX IF NOT EXISTS "Referral_status_qualifiedAt_idx" ON "Referral"("status", "qualifiedAt");

CREATE INDEX IF NOT EXISTS "VehicleUnit_status_createdAt_idx" ON "VehicleUnit"("status", "createdAt");

CREATE INDEX IF NOT EXISTS "Refund_orderId_status_idx" ON "Refund"("orderId", "status");

CREATE INDEX IF NOT EXISTS "Payment_orderId_status_idx" ON "Payment"("orderId", "status");

CREATE INDEX IF NOT EXISTS "MarketingEvent_orderId_type_idx" ON "MarketingEvent"("orderId", "type");
