import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sourceOf = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

const card = sourceOf("../components/vehicles/WaitlistCard.tsx");
const detailPage = sourceOf("../app/(storefront)/vehicles/[slug]/page.tsx");
const adminPage = sourceOf("../app/admin/waitlist/page.tsx");

test("WaitlistCard posts the public waitlist contract with optional trim, name and best-effort account token", () => {
  assert.match(
    card,
    /apiFetch<WaitlistResponse>\("\/waitlist",\s*\{\s*method: "POST",\s*token: token \?\? undefined,\s*body: JSON\.stringify\(body\),/,
  );
  const bodyBlock = card.slice(card.indexOf("const body:"), card.indexOf("const response"));
  assert.match(bodyBlock, /const body: \{ email: string; name\?: string; modelId: string; trimId\?: string \}/);
  assert.ok(bodyBlock.includes("email: normalizedEmail,"), "email is sent");
  assert.ok(bodyBlock.includes("modelId: model.id,"), "modelId is sent");
  assert.ok(bodyBlock.includes("if (normalizedName) body.name = normalizedName;"), "name is optional");
  assert.ok(bodyBlock.includes("if (trimId) body.trimId = trimId;"), "trimId is optional");
  // Public endpoint: token is sent when signed in so the server can link the account (only if email matches).
  assert.ok(card.includes("const { user, token } = useAuth();"));
  assert.doesNotMatch(card, /"\/waitlist\/|\/waitlist\?/);
});

test("WaitlistCard requires a valid email, validates before posting, and maps API errors to Vietnamese", () => {
  assert.match(card, /const EMAIL_PATTERN = \/\^\[\^\\s@\]\+@\[\^\\s@\]\+\\\.\[\^\\s@\]\+\$\/;/);
  assert.ok(card.includes('type="email"'));
  assert.ok(card.includes("required"));
  assert.ok(card.includes('aria-required="true"'));
  assert.ok(card.includes('role="alert"'));
  assert.ok(card.includes("Vui lòng nhập email để ghi nhận đăng ký."));
  assert.ok(card.includes("Email chưa đúng định dạng. Vui lòng kiểm tra lại."));
  assert.match(card, /if \(!EMAIL_PATTERN\.test\(normalizedEmail\)\) \{\s*setEmailError/);
  assert.ok(card.includes("setSubmitError(apiErrorMessageVi(err));"));
  assert.ok(card.includes("aria-invalid={emailError ? true : undefined}"));
  assert.ok(card.includes("aria-describedby={emailError ? emailErrorId : undefined}"));
  // Validation errors return before the request; no submit while a request is inflight.
  assert.match(card, /if \(submitting\) return;/);
  assert.ok(card.includes("disabled={submitting}"));
  assert.ok(card.includes("aria-busy={submitting}"));
  assert.ok(card.includes("Đang gửi…"));
});

test("WaitlistCard keeps honest copy and distinct success/already states", () => {
  assert.ok(card.includes("Nhận thông báo khi có cập nhật"));
  assert.ok(
    card.includes(
      "Đăng ký để được ghi nhận nhu cầu. Đăng nhập bằng email bạn dùng để nhận thông báo cập nhật trong Lạc Việt ID khi mẫu xe/phiên bản có thông tin mới.",
    ),
  );
  assert.ok(card.includes("Bất kỳ phiên bản"));
  assert.ok(card.includes('value=""'));
  assert.match(card, /trims\.map\(\(trim\) => \(\s*<option key=\{trim\.id\} value=\{trim\.id\}>/);
  assert.ok(
    card.includes(
      "setResult({ email: normalizedEmail, already: Boolean(response?.already), linked });",
    ),
  );
  assert.ok(card.includes('{result.already ? "Bạn đã đăng ký trước đó" : "Đã ghi nhận đăng ký"}'));
  assert.ok(card.includes("Thông báo cập nhật sẽ hiển thị trong Lạc Việt ID"));
  assert.ok(card.includes("Đăng nhập bằng email này để nhận thông báo cập nhật trong Lạc Việt ID."));
  assert.ok(card.includes('role="status"'));
  assert.ok(card.includes("Đăng ký email khác"));
  // Honest state: never promises an email send or confirmation email.
  assert.doesNotMatch(card, /gửi email|email xác nhận|sẽ gửi email|email thông báo/i);
});

test("WaitlistCard prefills the signed-in email but leaves it editable and reports linked state", () => {
  assert.ok(card.includes("const { user, token } = useAuth();"));
  assert.match(card, /if \(!emailEdited && user\?\.email\) setEmail\(user\.email\);/);
  assert.ok(card.includes("setEmailEdited(true);"));
  assert.ok(card.includes("setEmail(event.target.value);"));
  assert.ok(card.includes('htmlFor={emailInputId}'));
  assert.ok(card.includes('htmlFor={nameInputId}'));
  assert.ok(card.includes('htmlFor={trimSelectId}'));
  assert.match(
    card,
    /const linked = Boolean\(token && user\?\.email && normalizedEmail\.toLowerCase\(\) === user\.email\.trim\(\)\.toLowerCase\(\)\);/,
  );
});

test("WaitlistCard keeps accessible controls with focus rings and 44px targets", () => {
  assert.ok(card.includes("focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.ok((card.match(/min-h-11/g) ?? []).length >= 3, "selector, inputs and buttons reach 44px");
  assert.ok(card.includes('id={id}'));
  assert.ok(card.includes("aria-labelledby={headingId}"));
  assert.ok(card.includes("id={headingId}"));
  assert.ok(card.includes("<label htmlFor={trimSelectId}"));
  assert.ok(card.includes("<label htmlFor={emailInputId}"));
  assert.ok(card.includes("<label htmlFor={nameInputId}"));
});

test("vehicle detail page renders the waitlist section after the detail client and keeps SEO/review wiring", () => {
  assert.match(detailPage, /import \{ WaitlistCard \} from "@\/components\/vehicles\/WaitlistCard";/);
  assert.match(detailPage, /<WaitlistCard\s+id="waitlist"/);
  assert.ok(detailPage.includes("model={{ id: vehicle.id, slug: vehicle.slug, name: vehicle.name }}"));
  assert.ok(detailPage.includes("trims={vehicle.trims.map((trim) => ({ id: trim.id, name: trim.name }))}"));
  assert.ok(
    detailPage.indexOf("<WaitlistCard") > detailPage.indexOf("<VehicleDetailClient"),
    "waitlist section follows the main detail experience",
  );
  assert.ok(
    detailPage.includes("<VehicleDetailClient vehicle={vehicle} initialReviewAggregate={reviewAggregate} />"),
    "existing detail client props stay untouched",
  );
  assert.ok(detailPage.includes("export const revalidate = 60;"));
  assert.ok(detailPage.includes("vehicleProductJsonLd("));
  assert.ok(detailPage.includes("normalizeReviewAggregate(match)"));
});

test("admin waitlist page loads the paged list with status filter, token auth and summary KPIs", () => {
  assert.ok(adminPage.includes('const token = () => localStorage.getItem(STORAGE_KEYS.token);'));
  assert.match(adminPage, /apiFetch<WaitlistResponse>\(`\/admin\/waitlist\?\$\{params\.toString\(\)\}`, \{ token: token\(\) \}\)/);
  assert.ok(adminPage.includes("page: String(targetPage),"));
  assert.ok(adminPage.includes("limit: String(PAGE_SIZE),"));
  assert.ok(adminPage.includes('if (status && status !== "ALL") params.set("status", status);'));

  // Filter covers every lifecycle state plus an all-rows option.
  for (const [value, label] of [
    ["ALL", "Tất cả"],
    ["WAITING", "Đang chờ"],
    ["NOTIFIED", "Đã thông báo"],
    ["FULFILLED", "Đã xử lý"],
    ["CANCELLED", "Đã hủy"],
  ]) {
    assert.ok(adminPage.includes(`{ value: "${value}", label: "${label}" }`), `filter option ${value}`);
  }
  assert.ok(adminPage.includes('aria-label="Lọc theo trạng thái đăng ký"'));
  assert.match(adminPage, /onChange=\{\(value\) => \{\s*setPage\(1\);\s*setStatusFilter\(String\(value\)\);/);

  // Summary KPI cards read the API summary, never invented values.
  for (const [title, field] of [
    ["Đang chờ", "kpi.waiting"],
    ["Đã thông báo", "kpi.notified"],
    ["Đã xử lý", "kpi.fulfilled"],
    ["Đã hủy", "kpi.cancelled"],
  ]) {
    assert.ok(adminPage.includes(`title="${title}"`), `KPI ${title}`);
    assert.ok(adminPage.includes(field), `KPI field ${field}`);
  }
  assert.ok(adminPage.includes("setSummary(result?.summary ?? EMPTY_SUMMARY);"));
});

test("admin waitlist page renders customer, model/trim, vi-VN status and dates", () => {
  assert.match(adminPage, /new Intl\.DateTimeFormat\("vi-VN"/);
  assert.ok(adminPage.includes("function formatDateTimeVi("));
  assert.ok(adminPage.includes("{formatDateTimeVi(value)}"));
  assert.ok(adminPage.includes("{row.email}"));
  assert.ok(adminPage.includes("{row.name ?"));
  assert.ok(adminPage.includes("{row.modelName || row.modelSlug || \"—\"}"));
  assert.ok(adminPage.includes("{row.trimName || \"Bất kỳ phiên bản\"}"));
  for (const [status, label] of [
    ["WAITING", "Đang chờ"],
    ["NOTIFIED", "Đã thông báo"],
    ["FULFILLED", "Đã xử lý"],
    ["CANCELLED", "Đã hủy"],
  ]) {
    assert.ok(adminPage.includes(`${status}: "${label}"`), `status label ${status}`);
  }
  assert.ok(adminPage.includes("statusLabelVi(value)"));
  assert.ok(adminPage.includes("<Tag color={STATUS_TAG_COLORS[value]"));
});

test("admin waitlist actions use notify POST and status PATCH with per-row busy, confirmation and reload", () => {
  // Notify: only WAITING rows, POST with auth token, no body required.
  assert.ok(adminPage.includes("const canNotify = row.status === \"WAITING\";"));
  assert.match(
    adminPage,
    /apiFetch<WaitlistNotifyResponse>\(`\/admin\/waitlist\/\$\{row\.id\}\/notify`, \{\s*method: "POST",\s*token: token\(\),/,
  );
  assert.ok(adminPage.includes("result?.already"));
  assert.ok(adminPage.includes("Người đăng ký đã được thông báo trước đó."));

  // Fulfil/cancel: PATCH the documented status body with auth token.
  assert.ok(adminPage.includes('const canResolve = row.status === "WAITING" || row.status === "NOTIFIED";'));
  assert.match(
    adminPage,
    /apiFetch<WaitlistRow>\(`\/admin\/waitlist\/\$\{row\.id\}`, \{\s*method: "PATCH",\s*token: token\(\),\s*body: JSON\.stringify\(\{ status \}\),/,
  );
  assert.ok(adminPage.includes('const status = action === "fulfill" ? "FULFILLED" : "CANCELLED";'));

  // Per-row busy state disables concurrent actions and only reloads after success.
  assert.ok(adminPage.includes("if (busyKey) return;"));
  assert.ok(adminPage.includes("setBusyKey(`${row.id}:${action}`);"));
  assert.ok(adminPage.includes("const anyBusy = busyKey !== \"\";"));
  assert.ok(adminPage.includes("disabled={anyBusy}"));
  assert.ok(adminPage.includes("loading={busyKey === `${row.id}:notify`}"));
  assert.ok(adminPage.includes("loading={busyKey === `${row.id}:fulfill`}"));
  assert.ok(adminPage.includes("loading={busyKey === `${row.id}:cancel`}"));
  assert.ok(adminPage.includes("await load(page, statusFilter);"));

  // Cancel is confirmed through Popconfirm, never window.confirm.
  assert.ok(adminPage.includes("<Popconfirm"));
  assert.ok(adminPage.includes('title="Hủy đăng ký nhận thông báo này?"'));
  assert.ok(adminPage.includes('onConfirm={() => void runAction(row, "cancel")}'));
  assert.doesNotMatch(adminPage, /window\.(?:confirm|prompt)\b/);
});

test("admin waitlist handles guest no-inbox 409 honestly without blocking resolve actions", () => {
  assert.match(adminPage, /409: "Không thể gửi thông báo trong Lạc Việt ID cho người đăng ký này/);
  assert.ok(adminPage.includes("Bạn vẫn có thể đánh dấu Đã xử lý."));
  assert.ok(adminPage.includes("apiErrorMessageVi(e, {"));
  assert.ok(adminPage.includes("setActionError(msg);"));
  assert.ok(adminPage.includes('title="Không thực hiện được thao tác"'));
  assert.ok(adminPage.includes("description={actionError}"));
  // canResolve depends only on row status, not on a failed notify attempt.
  assert.ok(adminPage.includes('const canResolve = row.status === "WAITING" || row.status === "NOTIFIED";'));
});

test("admin waitlist covers loading, error retry, empty state, pagination and accessible controls", () => {
  assert.ok(adminPage.includes("setError(apiErrorMessageVi(e));"));
  assert.ok(adminPage.includes("setLoading(true);"));
  assert.ok(adminPage.includes("loading={loading}"));
  assert.ok(adminPage.includes("onClick={reload}"));
  assert.ok(adminPage.includes("Thử lại"));
  assert.ok(adminPage.includes('import { TableEmpty } from "@/components/admin/antd/TableEmpty";'));
  assert.ok(adminPage.includes("<TableEmpty"));
  assert.ok(adminPage.includes('title="Không có dữ liệu để hiển thị"'));
  assert.ok(adminPage.includes('title="Không có đăng ký nào ở trạng thái này"'));
  assert.ok(adminPage.includes('title="Chưa có đăng ký nhận thông báo"'));
  assert.ok(adminPage.includes("current: page,"));
  assert.ok(adminPage.includes("pageSize: PAGE_SIZE,"));
  assert.ok(adminPage.includes("total,"));
  assert.ok(adminPage.includes("onChange: (next) => setPage(next),"));
  assert.ok(adminPage.includes("showSizeChanger: false,"));
  // Stale responses are ignored per load sequence.
  assert.ok(adminPage.includes("if (seq !== seqRef.current) return;"));
  // 44px targets and visible focus rings on admin buttons.
  assert.ok((adminPage.match(/min-h-11/g) ?? []).length >= 5);
  assert.ok(adminPage.includes("focus-visible:ring-2"));
  assert.ok((adminPage.match(/\$\{FOCUS_RING\}/g) ?? []).length >= 5, "admin buttons share the focus-ring class");
  assert.ok(adminPage.includes("aria-label={`Gửi thông báo cho ${row.email}`}"));
  assert.ok(adminPage.includes("aria-label={`Hủy đăng ký nhận thông báo của ${row.email}`}"));
  assert.doesNotMatch(adminPage, /window\.(?:confirm|prompt)\b/);
});

test("no waitlist UI source uses native prompt or confirm dialogs", () => {
  for (const [name, source] of [
    ["WaitlistCard", card],
    ["vehicle detail page", detailPage],
    ["admin waitlist page", adminPage],
  ]) {
    assert.doesNotMatch(source, /window\.(?:prompt|confirm)\b/, `${name} must not use native dialogs`);
  }
});
