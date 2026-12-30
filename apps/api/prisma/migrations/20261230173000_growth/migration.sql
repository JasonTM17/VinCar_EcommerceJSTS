CREATE TABLE "GrowthSession" (
 id text PRIMARY KEY, source text NOT NULL, medium text NOT NULL, campaign text NOT NULL, device text NOT NULL,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastSeen" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "GrowthEvent" (
 id text PRIMARY KEY, "sessionId" text NOT NULL REFERENCES "GrowthSession"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 kind text NOT NULL, model text, "trimId" text, detail jsonb, "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "GrowthSession_createdAt_idx" ON "GrowthSession"("createdAt");
CREATE INDEX "GrowthSession_source_createdAt_idx" ON "GrowthSession"(source,"createdAt");
CREATE INDEX "GrowthSession_campaign_createdAt_idx" ON "GrowthSession"(campaign,"createdAt");
CREATE INDEX "GrowthSession_device_createdAt_idx" ON "GrowthSession"(device,"createdAt");
CREATE INDEX "GrowthEvent_sessionId_createdAt_idx" ON "GrowthEvent"("sessionId","createdAt");
CREATE INDEX "GrowthEvent_kind_createdAt_idx" ON "GrowthEvent"(kind,"createdAt");
CREATE INDEX "GrowthEvent_model_createdAt_idx" ON "GrowthEvent"(model,"createdAt");
CREATE INDEX "GrowthEvent_createdAt_idx" ON "GrowthEvent"("createdAt");
INSERT INTO "FeatureFlag"(id,key,description,"updatedAt") VALUES
('growth-events','growthEvents','Đo hành trình khi có đồng ý',now()),
('growth-finder','guidedFinder','Tìm xe theo 4 câu hỏi',now()),
('growth-cost','costPreview','So chi phí xe điện và xe xăng',now()),
('growth-garage','garageDrafts','Gara cấu hình xe',now()),
('growth-alerts','priceAlerts','Báo giảm giá trong tài khoản',now()),
('growth-home','homeResume','Tiếp tục hành trình tại trang chủ',now()),
('growth-dashboard','funnelDashboard','Phân tích hành trình mua xe',now())
ON CONFLICT (key) DO NOTHING;

-- Track later transitions from the original transaction, including asynchronous captures.
CREATE FUNCTION growth_transition() RETURNS trigger LANGUAGE plpgsql AS $growth$
DECLARE parent_key text; event_kind text;
BEGIN
 IF OLD.status = NEW.status THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='Order' THEN
   parent_key := 'order_created:' || NEW.id;
   event_kind := CASE NEW.status WHEN 'DEPOSIT_PAID' THEN 'deposit_paid' WHEN 'CANCELLED' THEN 'order_cancelled' END;
 ELSIF TG_TABLE_NAME='TestDrive' AND NEW.status='CANCELLED' THEN
   parent_key := 'test_drive_booked:' || NEW.id;
   event_kind := 'booking_cancelled';
 ELSIF TG_TABLE_NAME='Refund' AND NEW.status='PROCESSED' THEN
   parent_key := 'order_created:' || NEW."orderId";
   event_kind := 'refund_processed';
 END IF;
 IF event_kind IS NOT NULL AND EXISTS(SELECT FROM "FeatureFlag" WHERE key='growthEvents' AND enabled) THEN
   INSERT INTO "GrowthEvent"(id,kind,"sessionId",model,"trimId",detail)
   SELECT event_kind || ':' || NEW.id,event_kind,"sessionId",model,"trimId",jsonb_build_object('parent',parent_key)
   FROM "GrowthEvent" WHERE id=parent_key ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $growth$;
CREATE TRIGGER growth_order AFTER UPDATE OF status ON "Order" FOR EACH ROW EXECUTE FUNCTION growth_transition();
CREATE TRIGGER growth_booking AFTER UPDATE OF status ON "TestDrive" FOR EACH ROW EXECUTE FUNCTION growth_transition();
CREATE TRIGGER growth_refund AFTER UPDATE OF status ON "Refund" FOR EACH ROW EXECUTE FUNCTION growth_transition();
