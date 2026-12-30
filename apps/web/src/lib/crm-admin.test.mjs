import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sourceOf = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

test("admin opportunities page fetches CRM endpoints with the stored admin token and maps errors to vi-VN", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  assert.match(source, /^"use client";/m);
  assert.match(source, /import \{ STORAGE_KEYS \} from "@\/lib\/storage-keys";/);
  assert.match(source, /const token = \(\) => localStorage\.getItem\(STORAGE_KEYS\.token\);/);
  assert.doesNotMatch(source, /lacviet_token/);
  assert.doesNotMatch(source, /localStorage\.getItem\("lacviet_/);

  assert.match(source, /apiFetch<OpportunitiesResponse>\(`\/admin\/crm\/opportunities\?\$\{params\.toString\(\)\}`,/);
  assert.match(source, /apiFetch<CouponsResponse>\("\/admin\/crm\/coupons",\s*\{\s*token: token\(\)\s*\}\)/);
  assert.match(source, /apiFetch<\{ notificationId: string; userId: string; couponCode: string \| null \}>\(/);
  assert.match(source, /\/admin\/crm\/opportunities\/\$\{encodeURIComponent\(target\.customerId\)\}\/offer/);

  // Every request carries the token and every caught failure is mapped through api-error-vi.
  assert.ok((source.match(/token: token\(\)/g) ?? []).length >= 3);
  assert.ok((source.match(/apiErrorMessageVi\(e\)/g) ?? []).length >= 3);

  // Stale responses are ignored by per-loader sequence refs.
  assert.match(source, /const loadSeqRef = useRef\(0\);/);
  assert.match(source, /const couponsSeqRef = useRef\(0\);/);
  assert.match(source, /if \(seq !== loadSeqRef\.current\) return;/);
  assert.match(source, /if \(seq !== couponsSeqRef\.current\) return;/);
});

test("opportunity filters cover every segment and bounded day window", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  assert.match(source, /type OpportunityType = "QUOTE_EXPIRING" \| "TEST_DRIVE_FOLLOW_UP" \| "AT_RISK_CUSTOMER";/);
  assert.match(source, /type FilterType = "ALL" \| OpportunityType;/);
  for (const label of ["Tất cả", "Báo giá sắp hết hạn", "Lái thử chưa chốt", "Khách quay lại"]) {
    assert.ok(source.includes(label), `filter label ${label}`);
  }
  for (const value of ['"7"', '"30"', '"60"', '"90"', '"180"']) {
    assert.ok(source.includes(`value: ${value}`), `day option ${value}`);
  }
  assert.match(source, /const \[days, setDays\] = useState\("30"\);/);
  assert.match(source, /new URLSearchParams\(\{ type: typeFilter, days, limit: "100" \}\)/);
  assert.match(source, /<Segmented[\s\S]*?aria-label="Lọc loại cơ hội"[\s\S]*?onChange=\{\(value\) => setTypeFilter\(value as FilterType\)\}/);
  assert.match(source, /<Select<string>[\s\S]*?aria-label="Khoảng thời gian \(ngày\)"[\s\S]*?onChange=\{\(value\) => setDays\(value\)\}/);
  assert.match(source, /onChange=\{\(value\) => setTypeFilter\(value as FilterType\)\}[^>]*\n?\s*options=\{TYPE_OPTIONS\}/);
  assert.match(source, /aria-label="Tải lại danh sách cơ hội"/);
});

test("sending an offer supports optional coupon and message with busy/error/success feedback", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  assert.match(source, /const body: \{ couponCode\?: string; message\?: string \} = \{\};/);
  assert.match(source, /if \(couponCode !== NO_COUPON\) body\.couponCode = couponCode;/);
  assert.match(source, /if \(trimmedMessage\) body\.message = trimmedMessage;/);
  assert.match(source, /method: "POST",\s*token: token\(\),\s*body: JSON\.stringify\(body\)/);
  assert.match(source, /const trimmedMessage = messageText\.trim\(\);/);
  assert.match(source, /const messageInvalid = trimmedMessage\.length > 0 && \(trimmedMessage\.length < 3 \|\| trimmedMessage\.length > 280\);/);
  assert.match(source, /okButtonProps=\{\{ disabled: messageInvalid/);

  // No coupon is still a valid offer: only the selected allowlisted code is sent.
  assert.match(source, /const NO_COUPON = "__NO_COUPON__";/);
  assert.match(source, /value: NO_COUPON, label: "Không kèm mã giảm giá"/);
  assert.match(source, /\.\.\.coupons\.map\(\(coupon\) => \(\{ value: coupon\.code, label: couponLabel\(coupon\) \}\)\)/);

  // Per-action busy state, dialog-scoped error, toast/inline success and reload after send.
  assert.match(source, /setSending\(true\);\s*setSendingUserId\(target\.customerId\);\s*setSendError\(""\);/);
  assert.match(source, /loading=\{sending && sendingUserId === row\.customerId\}/);
  assert.match(source, /disabled=\{sending && sendingUserId !== row\.customerId\}/);
  assert.match(source, /\{sendError \? <Alert type="error" showIcon title=\{sendError\} \/> : null\}/);
  assert.match(source, /const notice = `Đã gửi ưu đãi cho \$\{target\.customerName\}\.`;/);
  assert.match(source, /setSuccess\(notice\);\s*toast\.success\(notice\);/);
  assert.match(source, /await loadOpportunities\(\);/);
  assert.match(source, /setSending\(false\);\s*setSendingUserId\(""\);/);
  assert.doesNotMatch(source, /window\.prompt/);

  // Honest copy: no invented discount claim; points out coupons are not created/changed here.
  assert.match(source, /không tạo hay thay đổi mã giảm giá/);
});

test("opportunities screen exposes loading, empty, retry and accessible controls", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  // Loading + skeleton, error retry, and explicit empty states.
  assert.match(source, /if \(!loaded\) \{|<Skeleton active/);
  assert.match(source, /title=\{error\}[\s\S]*?Thử lại/);
  assert.match(source, /<TableEmpty[\s\S]*?title=\{typeFilter === "ALL" \? "Chưa có cơ hội chuyển đổi" : "Không có cơ hội thuộc loại này"\}/);
  assert.match(source, /<TableEmpty title="Không tải được danh sách cơ hội"/);

  // KPI cards for total + the three segments.
  for (const title of ["Tổng cơ hội", "Báo giá sắp hết hạn", "Lái thử chưa chốt", "Khách quay lại"]) {
    assert.ok(source.includes(`title="${title}"`), `KPI card ${title}`);
  }
  assert.match(source, /summary\.total/);
  assert.match(source, /byType\.QUOTE_EXPIRING/);
  assert.match(source, /byType\.TEST_DRIVE_FOLLOW_UP/);
  assert.match(source, /byType\.AT_RISK_CUSTOMER/);

  // Accessible names, labels, focus ring and 44px controls.
  assert.match(source, /const CONTROL_CLASS = "min-h-11 focus-visible:ring-2 focus-visible:ring-\[#0066CC\]";/);
  assert.match(source, /htmlFor="offer-coupon"/);
  assert.match(source, /htmlFor="offer-message"/);
  assert.match(source, /id="offer-coupon"/);
  assert.match(source, /id="offer-message"/);
  assert.match(source, /aria-label="Mã giảm giá kèm ưu đãi"/);
  assert.match(source, /aria-label="Lời nhắn gửi khách hàng"/);
  assert.match(source, /aria-describedby="offer-message-count"/);
  assert.match(source, /id="offer-message-count" aria-live="polite"/);
  assert.match(source, /maxLength=\{280\}/);
  assert.match(source, /\{messageText\.length\}\/280 ký tự/);
  assert.match(source, /aria-label="Lọc loại cơ hội"/);
  assert.match(source, /aria-label="Khoảng thời gian \(ngày\)"/);
  assert.match(source, /aria-label=\{`Gửi ưu đãi cho \$\{row\.customerName\}: \$\{row\.actionLabel\}`\}/);
  assert.ok((source.match(/minHeight: 44/g) ?? []).length >= 4);
  assert.doesNotMatch(source, /\boutline-none\b/);
});

test("opportunities page types and renders RFM segment and suggested coupon defensively", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  assert.match(
    source,
    /type RfmSegment = "CHAMPIONS" \| "LOYAL" \| "NEW" \| "AT_RISK" \| "HIBERNATING" \| "PROMISING" \| "NO_ORDERS";/,
  );
  assert.match(source, /type SuggestedCoupon = \{[\s\S]*?code: string;[\s\S]*?reason: string;[\s\S]*?\};/);
  assert.match(source, /rfmSegment\?: RfmSegment \| string \| null;/);
  assert.match(source, /rfmLabel\?: string \| null;/);
  assert.match(source, /suggestedCoupon\?: SuggestedCoupon \| null;/);

  // vi-VN fallback labels mirror the backend/customers segment labels.
  for (const [key, label] of [
    ["CHAMPIONS", "Khách hàng vàng"],
    ["LOYAL", "Trung thành"],
    ["NEW", "Mới mua"],
    ["AT_RISK", "Có nguy cơ rời bỏ"],
    ["HIBERNATING", "Tạm ngưng"],
    ["PROMISING", "Tiềm năng"],
    ["NO_ORDERS", "Chưa mua hàng"],
  ]) {
    assert.match(source, new RegExp(`${key}: "${label}"`));
  }
  assert.match(source, /function rfmLabelVi\(row: Opportunity\): string \| null/);
  assert.match(source, /if \(fromApi\) return fromApi;/);
  assert.match(source, /RFM_LABELS\[segment as RfmSegment\] \?\? segment/);
  assert.match(source, /<StatusDotChip status=\{rfmTone\(row\)\} label=\{segmentLabel\} \/>/);

  // Row shows concise suggestion when present and an honest empty note when evaluated but absent.
  assert.match(source, /Gợi ý: \{suggestion\.code\}/);
  assert.match(source, /suggestion\.reason/);
  assert.match(source, /Chưa có mã gợi ý/);
});

test("offer modal pre-selects the suggested coupon only when it exists in the loaded coupons list", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  assert.match(source, /const suggestedCode = row\.suggestedCoupon\?\.code;/);
  assert.match(
    source,
    /suggestedCode && coupons\.some\(\(coupon\) => coupon\.code === suggestedCode\) \? suggestedCode : NO_COUPON;/,
  );
  assert.match(source, /setCouponCode\(preselected\);/);
  assert.match(source, /const offerSuggestionAvailable =[\s\S]*?coupons\.some\(\(coupon\) => coupon\.code === offerSuggestion\.code\);/);
  assert.match(source, /\{offerSuggestion \? \(/);
  assert.match(source, /Gợi ý theo RFM: \{offerRfmLabel \?\? "Chưa phân khúc"\}/);
  assert.match(source, /\{offerSuggestion\.code\}/);
  assert.match(source, /\{offerSuggestion\.name\}/);
  assert.match(source, /\{offerSuggestion\.reason\}/);
  assert.match(source, /Mã gợi ý không có trong danh sách mã giảm giá đang hoạt động; không tự chọn/);
  assert.match(source, /Đã chọn sẵn mã gợi ý; có thể đổi hoặc bỏ chọn\./);

  // Manual override stays available and the admin's choice is never force-reset.
  assert.match(source, /function handleCouponChange\(value: string\) \{\s*couponTouchedRef\.current = true;\s*setCouponCode\(value\);\s*\}/);
  assert.match(source, /onChange=\{handleCouponChange\}/);
  assert.equal((source.match(/setCouponCode\(NO_COUPON\)/g) ?? []).length, 1);

  // POST body shape remains exactly optional couponCode/message.
  assert.match(source, /const body: \{ couponCode\?: string; message\?: string \} = \{\};/);
  assert.match(source, /if \(couponCode !== NO_COUPON\) body\.couponCode = couponCode;/);
});

test("suggested coupon lifecycle handles opening before coupons load and never overwrites a manual choice", () => {
  const source = sourceOf("../app/admin/opportunities/page.tsx");

  assert.match(source, /const couponTouchedRef = useRef\(false\);/);
  // Opening resets the touched flag and still pre-selects when coupons are already loaded.
  assert.match(
    source,
    /function openOffer\(row: Opportunity\) \{[\s\S]*?const suggestedCode = row\.suggestedCoupon\?\.code;[\s\S]*?couponTouchedRef\.current = false;[\s\S]*?setCouponCode\(preselected\);/,
  );
  // Select changes mark the modal choice as manual.
  assert.match(source, /function handleCouponChange\(value: string\) \{\s*couponTouchedRef\.current = true;\s*setCouponCode\(value\);\s*\}/);

  // Settling effect runs only for the open modal and only while untouched.
  assert.match(
    source,
    /useEffect\(\(\) => \{\s*if \(!offerTarget \|\| couponTouchedRef\.current\) return;\s*const suggestedCode = offerTarget\.suggestedCoupon\?\.code;\s*if \(suggestedCode && coupons\.some\(\(coupon\) => coupon\.code === suggestedCode\)\) \{\s*setCouponCode\(\(current\) => \(current === suggestedCode \? current : suggestedCode\)\);\s*return;\s*\}\s*if \(couponsLoading\) return;\s*setCouponCode\(\(current\) => \(current === NO_COUPON \? current : NO_COUPON\)\);\s*\}, \[offerTarget, coupons, couponsLoading\]\);/,
  );
  assert.match(source, /const couponsSettled = couponsLoaded && !couponsLoading;/);

  // Suggestion box shows loading copy until settled, then honest error/unavailable copy.
  assert.match(source, /!couponsSettled \? \(/);
  assert.match(source, /Đang tải danh sách mã giảm giá để kiểm tra mã gợi ý…/);
  assert.match(source, /couponsError \? \(/);
  assert.match(source, /Chưa tải được danh sách mã giảm giá nên không tự chọn mã gợi ý/);
  assert.match(source, /Mã gợi ý không có trong danh sách mã giảm giá đang hoạt động; không tự chọn/);
});

test("AdminShell adds all three growth-toolkit nav entries to the shared mobile/desktop nav", () => {
  const shell = sourceOf("../components/admin/AdminShell.tsx");

  for (const [href, label] of [
    ["/admin/opportunities", "Cơ hội chuyển đổi"],
    ["/admin/waitlist", "Danh sách chờ"],
    ["/admin/loyalty", "Khách hàng thân thiết"],
  ]) {
    assert.ok(shell.includes(`href: "${href}"`), `nav href ${href}`);
    assert.ok(shell.includes(`label: "${label}"`), `nav label ${label}`);
  }

  // New entries are ADMIN-only and merged into the same list used by both nav
  // rendering and deeper-match active highlighting.
  assert.match(shell, /const ADMIN_CRM_NAV_ITEMS: AdminNavItem\[\] = \[/);
  assert.match(shell, /roles: \["ADMIN"\]/);
  assert.match(shell, /const NAV_ITEMS: AdminNavItem\[\] = \[\.\.\.ADMIN_NAV_ITEMS, \.\.\.ADMIN_CRM_NAV_ITEMS\];/);
  assert.match(shell, /const hasDeeperMatch = NAV_ITEMS\.some\(/);
  assert.match(shell, /\(\) => NAV_ITEMS\.filter\(\(item\) => !item\.roles/);
  assert.doesNotMatch(shell, /const hasDeeperMatch = ADMIN_NAV_ITEMS\.some\(/);
  assert.doesNotMatch(shell, /\(\) => ADMIN_NAV_ITEMS\.filter\(\(item\) => !item\.roles/);
  assert.match(shell, /"\/admin\/opportunities":/);
  assert.match(shell, /"\/admin\/waitlist":/);
  assert.match(shell, /"\/admin\/loyalty":/);
});
