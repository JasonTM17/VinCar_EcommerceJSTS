-- Additive hot-path indexes for public storefront catalog reads:
--   * GET /vehicles filters status=PUBLISHED and orders by createdAt DESC
--   * GET /dealers filters active dealers and orders by name
--   * GET /promotions filters active window (status + startsAt/endsAt)
CREATE INDEX "VehicleModel_status_createdAt_idx" ON "VehicleModel"("status", "createdAt");
CREATE INDEX "Dealer_status_name_idx" ON "Dealer"("status", "name");
CREATE INDEX "Promotion_status_startsAt_endsAt_idx" ON "Promotion"("status", "startsAt", "endsAt");
