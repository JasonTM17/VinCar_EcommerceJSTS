import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const sourceOf = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");

const chatWidget = sourceOf("../components/chat/ChatWidget.tsx");
const chatLeadForm = sourceOf("../components/chat/ChatLeadForm.tsx");
const adminPage = sourceOf("../app/admin/chat-leads/page.tsx");
const adminShell = sourceOf("../components/admin/AdminShell.tsx");

test("ChatWidget toggles an inline lead form panel and preserves all existing chat behavior", () => {
  assert.ok(chatWidget.includes('import { ChatLeadForm } from "./ChatLeadForm";'));
  assert.ok(chatWidget.includes("const [leadFormOpen, setLeadFormOpen] = useState(false);"));
  assert.ok(chatWidget.includes("setLeadFormOpen((value) => !value)"));

  // Entry action toggles the inline panel within the fixed-height widget.
  assert.ok(chatWidget.includes('"Để lại thông tin tư vấn"'));
  assert.ok(chatWidget.includes('"Quay lại trò chuyện"'));
  assert.ok(chatWidget.includes("aria-expanded={leadFormOpen}"));
  assert.ok(chatWidget.includes('aria-controls={leadFormOpen ? "chat-lead-panel" : undefined}'));
  assert.ok(chatWidget.includes('id="chat-lead-panel"'));
  // The form stays mounted and is hidden with CSS, preserving typed state across toggles/close.
  assert.match(
    chatWidget,
    /className=\{\s*leadFormOpen\s*\?\s*"custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-\[#FAFAFA\] px-4 py-4"\s*:\s*"hidden"\s*\}/,
  );
  assert.ok(chatWidget.includes('className={leadFormOpen ? "hidden" : "flex min-h-0 flex-1 flex-col"}'));
  assert.ok(chatWidget.includes('className={`fixed bottom-24 right-4 z-[70]'));
  assert.ok(chatWidget.includes('open ? "flex" : "hidden"'));
  assert.equal(chatWidget.includes("{open && ("), false, "widget section stays mounted while closed");
  // Hidden modelSlug is derived from the current storefront path; sessionId comes from the live chat session.
  assert.ok(
    chatWidget.includes(
      "<ChatLeadForm active={open && leadFormOpen} modelSlug={vehicleSlugFromPath(pathname)} sessionId={sessionId} />",
    ),
  );
  assert.ok(chatWidget.includes("<PhoneCall"));

  // Scroll returns to the latest message whenever the chat view becomes visible again.
  assert.ok(chatWidget.includes("if (!open || leadFormOpen) return;"));
  assert.ok(chatWidget.includes("}, [messages, loading, open, leadFormOpen]);"));
  // Escape returns from the form to chat (draft stays mounted) before closing the widget.
  assert.match(
    chatWidget,
    /if \(event\.key !== "Escape"\) return;[\s\S]*?if \(leadFormOpen\) \{\s*setLeadFormOpen\(false\);\s*return;\s*\}\s*setOpen\(false\);/,
  );

  // Existing chat features stay intact.
  for (const marker of [
    'role="log"',
    "aria-label=\"Hội thoại tư vấn\"",
    "<ChatMessageList messages={messages} />",
    "chatSuggestions(pathname)",
    "sendMessage",
    "/chat/messages",
    "/chat/sessions/${sessionId}/messages",
    'method: "DELETE"',
    "deleteConversation",
    "setConfirmDelete(true)",
    "confirmDelete",
    "event.key !== \"Escape\"",
    "setOpen(false)",
    "lacviet-auth-changed",
    "<ZaloEscalationRow />",
    "<ZaloFab />",
    "aria-label=\"Đóng tư vấn\"",
    "aria-label={open ? \"Đóng tư vấn xe\" : \"Mở tư vấn xe\"}",
    "if (open && !leadFormOpen) inputRef.current?.focus();",
  ]) {
    assert.ok(chatWidget.includes(marker), `ChatWidget keeps ${marker}`);
  }
  // Form panel does not use native blocking dialogs.
  assert.doesNotMatch(chatWidget, /window\.(?:prompt|confirm|alert)\b/);
  // Visible focus ring and 44px controls remain on the toggle.
  assert.ok(chatWidget.includes("min-h-11"));
  assert.ok(chatWidget.includes("focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
});

test("ChatLeadForm posts the public lead contract with best-effort token and only defined optional fields", () => {
  assert.match(
    chatLeadForm,
    /apiFetch<LeadResponse>\("\/chat\/leads",\s*\{\s*method: "POST",\s*token,\s*body: JSON\.stringify\(body\),\s*\}\)/,
  );
  assert.ok(chatLeadForm.includes("const token = window.localStorage.getItem(STORAGE_KEYS.token);"));
  assert.match(
    chatLeadForm,
    /const body: LeadBody = \{\s*name: normalizedName,\s*phone: normalizedPhone,\s*consent: true,\s*\};/,
  );
  assert.ok(chatLeadForm.includes("if (normalizedEmail) body.email = normalizedEmail;"));
  assert.ok(chatLeadForm.includes("if (normalizedMessage) body.message = normalizedMessage;"));
  assert.ok(chatLeadForm.includes("if (modelSlug) body.modelSlug = modelSlug;"));
  assert.ok(chatLeadForm.includes("if (sessionId) body.sessionId = sessionId;"));
  // Never sends empty optional keys.
  for (const absent of ["email: normalizedEmail,", "message: normalizedMessage,"]) {
    assert.equal(chatLeadForm.includes(absent), false, `body must omit ${absent}`);
  }
});

test("ChatLeadForm retries once without modelSlug/sessionId on LEAD_MODEL_INVALID or LEAD_SESSION_INVALID", () => {
  assert.ok(chatLeadForm.includes('import { ApiError, apiFetch } from "@/lib/api";'));
  assert.ok(chatLeadForm.includes("function leadErrorCodeOf("));
  assert.ok(chatLeadForm.includes("const details = candidate.details;"));
  assert.ok(chatLeadForm.includes("const rawMessage = (details as { message?: unknown }).message;"));
  assert.ok(chatLeadForm.includes('candidate.message.replace(/^API\\s+\\d{3}\\s*:\\s*/, "")'));
  assert.ok(chatLeadForm.includes("const hasMetadata = Boolean(body.modelSlug || body.sessionId);"));
  assert.ok(
    chatLeadForm.includes(
      'if ((code === "LEAD_MODEL_INVALID" || code === "LEAD_SESSION_INVALID") && hasMetadata) {',
    ),
  );
  assert.ok(chatLeadForm.includes("const retryBody: LeadBody = { ...body };"));
  assert.ok(chatLeadForm.includes("delete retryBody.modelSlug;"));
  assert.ok(chatLeadForm.includes("delete retryBody.sessionId;"));
  assert.ok(chatLeadForm.includes("body: JSON.stringify(retryBody),"));
  assert.ok(chatLeadForm.includes("token,"));
  // Exactly one initial POST plus one metadata-stripped retry; never a retry loop.
  assert.equal((chatLeadForm.match(/apiFetch<LeadResponse>\("\/chat\/leads"/g) ?? []).length, 2);
  assert.equal(/\bwhile\s*\(/.test(chatLeadForm), false, "retry is single-pass, not a loop");
  // Non-metadata validation errors (e.g. consent) are rethrown without retry.
  assert.equal(
    /code === "LEAD_MODEL_INVALID" \|\| code === "LEAD_SESSION_INVALID"\) && hasMetadata/.test(chatLeadForm),
    true,
  );
  assert.equal(chatLeadForm.includes("delete retryBody.consent;"), false);
  assert.equal(chatLeadForm.includes("LEAD_CONSENT_REQUIRED"), false);
  // Invalid session metadata is omitted on retry rather than deleting stored chat state.
  assert.equal(chatLeadForm.includes("removeItem(SESSION_KEY"), false);
  assert.equal(chatLeadForm.includes("localStorage.removeItem"), false);
});

test("ChatLeadForm manages focus when opened, after success, server errors and starting another request", () => {
  assert.ok(chatLeadForm.includes("active?: boolean;"));
  assert.ok(chatLeadForm.includes("active = true"));
  assert.ok(chatLeadForm.includes("const resultRef = useRef<HTMLDivElement>(null);"));
  assert.ok(chatLeadForm.includes("const submitErrorRef = useRef<HTMLParagraphElement>(null);"));
  assert.ok(chatLeadForm.includes("const hadResultRef = useRef(false);"));
  assert.match(
    chatLeadForm,
    /useEffect\(\(\) => \{\s*if \(!active\) return;\s*if \(result\) resultRef\.current\?\.focus\(\);\s*else if \(submitError\) submitErrorRef\.current\?\.focus\(\);\s*else nameRef\.current\?\.focus\(\);/,
  );
  assert.match(
    chatLeadForm,
    /useEffect\(\(\) => \{\s*if \(result\) \{\s*hadResultRef\.current = true;\s*resultRef\.current\?\.focus\(\);\s*\} else if \(hadResultRef\.current\) \{\s*hadResultRef\.current = false;\s*nameRef\.current\?\.focus\(\);\s*\}\s*\}, \[result\]\);/,
  );
  assert.match(
    chatLeadForm,
    /useEffect\(\(\) => \{\s*if \(submitError\) submitErrorRef\.current\?\.focus\(\);\s*\}, \[submitError\]\);/,
  );
  assert.ok(chatLeadForm.includes("ref={resultRef}"));
  assert.ok(chatLeadForm.includes("tabIndex={-1}"));
  assert.ok(chatLeadForm.includes('role="status"'));
  assert.ok(chatLeadForm.includes("ref={submitErrorRef}"));
  assert.ok(chatLeadForm.includes('role="alert"'));
  assert.ok(chatLeadForm.includes("setResult({ already: Boolean(response?.already) });"));
  assert.ok(chatLeadForm.includes("setSubmitError(apiErrorMessageVi(err));"));
  assert.ok(chatLeadForm.includes("disabled={submitting}"));
  assert.ok(chatLeadForm.includes("aria-busy={submitting}"));
});

test("ChatLeadForm prefills name/email from stored user and validates name, phone, email and consent before posting", () => {
  assert.ok(chatLeadForm.includes("STORAGE_KEYS.user"));
  assert.ok(chatLeadForm.includes("if (!nameEdited && typeof parsed.name === \"string\" && parsed.name.trim())"));
  assert.ok(chatLeadForm.includes("if (!emailEdited && typeof parsed.email === \"string\" && parsed.email.trim())"));
  assert.ok(chatLeadForm.includes("window.addEventListener(\"lacviet-auth-changed\", prefill);"));

  // Consent checkbox with accessible label, required, and explicit inline error.
  assert.ok(
    chatLeadForm.includes(
      "<span>Tôi đồng ý để Lạc Việt EV liên hệ tư vấn qua số điện thoại/email đã cung cấp.</span>",
    ),
  );
  assert.ok(chatLeadForm.includes("Vui lòng đồng ý để Lạc Việt EV liên hệ tư vấn."));
  assert.ok(chatLeadForm.includes("if (!consent) {"));

  // Client-side name, phone and optional email validation.
  assert.ok(chatLeadForm.includes("const PHONE_ALLOWED_PATTERN = /^[0-9+(). -]+$/;"));
  assert.ok(chatLeadForm.includes("const EMAIL_PATTERN = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;"));
  assert.ok(chatLeadForm.includes("normalizedName.length < 2 || normalizedName.length > 100"));
  assert.ok(chatLeadForm.includes("if (digits < 8 || digits > 15) {"));
  assert.ok(chatLeadForm.includes("Số điện thoại cần từ 8 đến 15 chữ số."));
  assert.ok(chatLeadForm.includes("Họ tên cần từ 2 đến 100 ký tự."));
  assert.ok(chatLeadForm.includes("if (normalizedEmail && !EMAIL_PATTERN.test(normalizedEmail)) {"));
  assert.ok(chatLeadForm.includes("Email chưa đúng định dạng. Vui lòng kiểm tra lại."));
  assert.ok(chatLeadForm.includes("noValidate"));
  assert.ok(chatLeadForm.includes("if (submitting) return;"));
  assert.ok(chatLeadForm.includes("firstInvalid.focus();"));
  assert.ok(chatLeadForm.includes('inputMode="tel"'));
  assert.ok(chatLeadForm.includes('type="tel"'));
  assert.ok(chatLeadForm.includes('autoComplete="tel"'));
  assert.ok(chatLeadForm.includes('type="email"'));
  assert.ok(chatLeadForm.includes('aria-required="true"'));
  assert.ok(chatLeadForm.includes('aria-invalid={phoneError ? true : undefined}'));
  assert.ok(chatLeadForm.includes('aria-describedby={phoneError ? phoneErrorId : undefined}'));

  // Validation returns before any request; native validation is bypassed for inline errors.
  assert.ok(
    chatLeadForm.indexOf("if (firstInvalid) {") > -1 &&
      chatLeadForm.indexOf("if (firstInvalid) {") < chatLeadForm.indexOf('apiFetch<LeadResponse>("/chat/leads"'),
    "validation guard precedes the API call",
  );
});

test("ChatLeadForm shows honest success/already states, API errors via apiErrorMessageVi and accessible controls", () => {
  assert.ok(chatLeadForm.includes("setResult({ already: Boolean(response?.already) });"));
  assert.ok(chatLeadForm.includes('{result.already ? "Yêu cầu của bạn đã được ghi nhận trước đó" : "Đã ghi nhận yêu cầu tư vấn"}'));
  assert.ok(chatLeadForm.includes("Gửi yêu cầu khác"));
  assert.ok(chatLeadForm.includes('role="status"'));
  assert.ok(chatLeadForm.includes('role="alert"'));
  assert.ok(chatLeadForm.includes("setSubmitError(apiErrorMessageVi(err));"));
  assert.ok(chatLeadForm.includes("disabled={submitting}"));
  assert.ok(chatLeadForm.includes("aria-busy={submitting}"));
  assert.ok(chatLeadForm.includes("Đang gửi…"));

  // Message textarea is bounded at 1000 with a live char count.
  assert.ok(chatLeadForm.includes("maxLength={1000}"));
  assert.ok(chatLeadForm.includes("{message.length}/1000 ký tự"));
  assert.ok(chatLeadForm.includes("<textarea"));

  // Honest copy: no response-time promise or email-sent claim.
  assert.doesNotMatch(chatLeadForm, /gửi email|email xác nhận|sẽ gửi email|trong vòng \d|xác nhận qua email/i);

  // Inherited focus ring contract, 44px controls and native-dialog ban.
  assert.ok((chatLeadForm.match(/min-h-11/g) ?? []).length >= 3);
  assert.ok(chatLeadForm.includes("focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.doesNotMatch(chatLeadForm, /window\.(?:prompt|confirm|alert)\b/);
});

test("admin chat-leads page loads paged data with token auth, query params, stale guard and filter form", () => {
  assert.ok(adminPage.includes("const token = () => localStorage.getItem(STORAGE_KEYS.token);"));
  assert.ok(adminPage.includes("const PAGE_SIZE = 15;"));
  assert.match(
    adminPage,
    /apiFetch<ChatLeadsResponse>\(`\/admin\/chat-leads\?\$\{params\.toString\(\)\}`, \{ token: token\(\) \}\)/,
  );
  assert.ok(adminPage.includes("page: String(targetPage),"));
  assert.ok(adminPage.includes("limit: String(PAGE_SIZE),"));
  assert.ok(adminPage.includes('if (appliedStatus && appliedStatus !== "ALL") params.set("status", appliedStatus);'));
  assert.ok(adminPage.includes("if (appliedQ) params.set(\"q\", appliedQ);"));
  assert.ok(adminPage.includes("const seq = ++seqRef.current;"));
  assert.ok((adminPage.match(/if \(seq !== seqRef\.current\) return;/g) ?? []).length >= 2);
  assert.ok(adminPage.includes("setSummary(result?.summary ?? EMPTY_SUMMARY);"));
  assert.ok(adminPage.includes("const list = Array.isArray(result?.data) ? result.data : [];"));

  // Filter options with vi-VN labels, form submit and reset.
  for (const [value, label] of [
    ["ALL", "Tất cả"],
    ["NEW", "Mới"],
    ["CONTACTED", "Đã liên hệ"],
    ["QUALIFIED", "Đủ điều kiện"],
    ["CLOSED", "Đã đóng"],
  ]) {
    assert.ok(adminPage.includes(`{ value: "${value}", label: "${label}" }`), `filter option ${value}`);
  }
  assert.ok(adminPage.includes("onSubmit={applyFilters}"));
  assert.ok(adminPage.includes("function applyFilters(event?: FormEvent<HTMLFormElement>)"));
  assert.ok(adminPage.includes("htmlType=\"submit\""));
  assert.ok(adminPage.includes("onClick={resetFilters}"));
  assert.ok(adminPage.includes('aria-label="Tìm theo tên, số điện thoại hoặc email"'));
  assert.ok(adminPage.includes('aria-label="Lọc theo trạng thái yêu cầu tư vấn"'));
  assert.ok(adminPage.includes("const [draftQ, setDraftQ] = useState(\"\");"));
  assert.ok(adminPage.includes("const [appliedQ, setAppliedQ] = useState(\"\");"));
});

test("admin chat-leads page shows summary KPIs, status chips, tel links and vi-VN dates without fake data", () => {
  assert.ok(adminPage.includes('new Intl.DateTimeFormat("vi-VN"'));
  assert.ok(adminPage.includes("function formatDateTimeVi("));
  assert.ok(adminPage.includes("{formatDateTimeVi(value)}"));
  assert.ok(adminPage.includes('dataIndex: "createdAt"'));
  assert.ok(adminPage.includes('dataIndex: "contactedAt"'));
  assert.ok(adminPage.includes('dataIndex: "status"'));

  for (const [title, field] of [
    ["Tổng yêu cầu", "summary.total"],
    ["Mới", "summary.new"],
    ["Đã liên hệ", "summary.contacted"],
    ["Đủ điều kiện", "summary.qualified"],
    ["Đã đóng", "summary.closed"],
  ]) {
    assert.ok(adminPage.includes(`title="${title}"`), `KPI title ${title}`);
    assert.ok(adminPage.includes(field), `KPI field ${field}`);
  }

  for (const [status, label] of [
    ["NEW", "Mới"],
    ["CONTACTED", "Đã liên hệ"],
    ["QUALIFIED", "Đủ điều kiện"],
    ["CLOSED", "Đã đóng"],
  ]) {
    assert.ok(adminPage.includes(`${status}: "${label}"`), `status label ${status}`);
  }
  assert.ok(adminPage.includes("statusLabelVi(value)"));
  assert.ok(adminPage.includes("STATUS_TAG_COLORS[value]"));

  assert.ok(adminPage.includes("href={telHref(row.phone)}"));
  assert.match(adminPage, /aria-label=\{`Gọi \$\{row\.name \|\| row\.phone\}: \$\{row\.phone\}`\}/);
  assert.ok(adminPage.includes('linked ? "Tài khoản" : "Khách"'));
  assert.ok(adminPage.includes("hasLinkedAccount(row.linkedAccount)"));
  assert.ok(adminPage.includes('{row.modelName || row.modelSlug || "—"}'));
  assert.ok(adminPage.includes("{row.message || \"—\"}"));
  assert.ok(adminPage.includes("{row.dealerName || \"—\"}"));
  assert.ok(adminPage.includes("{row.note || \"—\"}"));
  assert.ok(adminPage.includes("{row.email || \"—\"}"));
  assert.ok(adminPage.includes("dataSource={rows}"));
  assert.ok(adminPage.includes("scroll={{ x: 1700 }}"));
});

test("admin chat-leads updates use PATCH with only changed fields, per-row busy/errors, note limit and dealer select", () => {
  // Quick status action: PATCH only the next status.
  assert.match(
    adminPage,
    /apiFetch<ChatLeadRow>\(`\/admin\/chat-leads\/\$\{encodeURIComponent\(row\.id\)\}`, \{\s*method: "PATCH",\s*token: token\(\),\s*body: JSON\.stringify\(\{ status: next \}\),\s*\}\)/,
  );
  // Edit modal: PATCH only changed/provided status/note/dealerId.
  assert.match(
    adminPage,
    /apiFetch<ChatLeadRow>\(`\/admin\/chat-leads\/\$\{encodeURIComponent\(editRow\.id\)\}`, \{\s*method: "PATCH",\s*token: token\(\),\s*body: JSON\.stringify\(body\),\s*\}\)/,
  );
  assert.ok(adminPage.includes("const body: UpdateLeadBody = {};"));
  assert.ok(adminPage.includes("if (editStatus !== editRow.status) body.status = editStatus;"));
  assert.ok(adminPage.includes("if (normalizedNote !== originalNote) body.note = normalizedNote;"));
  assert.ok(adminPage.includes("if (editDealerId !== originalDealerId) body.dealerId = editDealerId || null;"));
  assert.ok(adminPage.includes("if (Object.keys(body).length === 0) {"));
  assert.ok(adminPage.includes("Chưa có thay đổi nào để lưu."));

  // Per-row busy/error and reload after update.
  assert.ok(adminPage.includes("setBusyRowId(row.id);"));
  assert.ok(adminPage.includes("loading={busyRowId === row.id}"));
  assert.ok(adminPage.includes("const anyBusy = busyRowId !== \"\" || saving;"));
  assert.ok(adminPage.includes("disabled={anyBusy}"));
  assert.ok(adminPage.includes("setRowErrors((current) => ({ ...current, [row.id]: msg }));"));
  assert.ok(adminPage.includes("{rowErrors[row.id] ?"));
  assert.ok(adminPage.includes("setSuccess(notice);"));
  assert.ok(adminPage.includes("void message.success(notice);"));

  // Reloads after PATCH bump reloadKey so the effect loads with the current
  // page/filters instead of reusing the click-time load closure.
  const quickUpdateBlock = adminPage.slice(
    adminPage.indexOf("async function quickUpdate"),
    adminPage.indexOf("async function saveEdit"),
  );
  const saveEditBlock = adminPage.slice(
    adminPage.indexOf("async function saveEdit"),
    adminPage.indexOf("const dealerOptions"),
  );
  assert.ok(quickUpdateBlock.includes("setReloadKey((key) => key + 1);"));
  assert.ok(saveEditBlock.includes("setReloadKey((key) => key + 1);"));
  assert.equal(quickUpdateBlock.includes("await load()"), false);
  assert.equal(quickUpdateBlock.includes("load("), false);
  assert.equal(saveEditBlock.includes("await load()"), false);
  assert.equal(saveEditBlock.includes("load("), false);
  assert.ok(adminPage.includes("}, [page, appliedQ, appliedStatus, reloadKey]);"));
  assert.match(adminPage, /useEffect\(\(\) => \{\s*void load\(\);\s*\}, \[load\]\);/);
  assert.ok(adminPage.includes("const seq = ++seqRef.current;"));
  assert.ok(adminPage.includes("if (seq !== seqRef.current) return;"));

  // Note textarea bounded at 1000 with a single labelled live counter and validation.
  assert.ok(adminPage.includes("maxLength={1000}"));
  assert.ok(adminPage.includes("{editNote.length}/1000 ký tự"));
  assert.ok(adminPage.includes("if (editNote.length > 1000) {"));
  assert.ok(adminPage.includes('aria-label="Ghi chú nội bộ"'));
  assert.ok(adminPage.includes('aria-describedby="chat-lead-edit-note-count"'));
  assert.ok(adminPage.includes('id="chat-lead-edit-note-count"'));
  assert.equal(/\bshowCount\b/.test(adminPage), false, "no duplicate AntD showCount counter");

  // Any edit (status, note, dealer) clears a stale edit error.
  assert.match(
    adminPage,
    /onChange=\{\(value\) => \{\s*setEditStatus\(value\);\s*if \(editError\) setEditError\(""\);\s*\}\}/,
  );
  assert.match(
    adminPage,
    /onChange=\{\(value\) => \{\s*setEditDealerId\(value \?\? ""\);\s*if \(editError\) setEditError\(""\);\s*\}\}/,
  );
  assert.match(adminPage, /onChange=\{\(event\) => \{\s*setEditNote\(event\.target\.value\);\s*if \(editError\) setEditError\(""\);\s*\}\}/);

  // Dealer assignment fetches public /dealers defensively and degrades gracefully.
  assert.ok(adminPage.includes('apiFetch<DealerListResponse>("/dealers")'));
  assert.ok(adminPage.includes("Array.isArray(result)"));
  assert.ok(adminPage.includes("?.data ?? []"));
  assert.ok(adminPage.includes('setDealersError("Không tải được danh sách showroom.")'));
  assert.ok(adminPage.includes("{dealersError ? ("));
  assert.ok(adminPage.includes('title={dealersError}'));
  assert.ok(adminPage.includes('label: "Chưa phân công"'));

  // Modal wires status, note and dealer via accessible labels.
  assert.ok(adminPage.includes("<Modal"));
  assert.ok(adminPage.includes('htmlFor="chat-lead-edit-status"'));
  assert.ok(adminPage.includes('htmlFor="chat-lead-edit-note"'));
  assert.ok(adminPage.includes('htmlFor="chat-lead-edit-dealer"'));
  assert.ok(adminPage.includes('aria-label="Trạng thái yêu cầu tư vấn"'));
  assert.ok(adminPage.includes('aria-label="Showroom phụ trách"'));
  assert.ok(adminPage.includes("onOk={() => void saveEdit()}"));
  assert.ok(adminPage.includes("disabled={saving}"));

  assert.doesNotMatch(adminPage, /window\.(?:prompt|confirm|alert)\b/);
});

test("admin chat-leads handles loading skeleton, error retry, empty states, pagination and accessible controls", () => {
  assert.ok(adminPage.includes("setLoading(true);"));
  assert.ok(adminPage.includes("setError(apiErrorMessageVi(e));"));
  assert.ok(adminPage.includes("setError(\"\");"));
  assert.ok(adminPage.includes("{!loaded ? ("));
  assert.ok(adminPage.includes("<Skeleton"));
  assert.ok(adminPage.includes('aria-hidden="true"'));
  assert.ok(adminPage.includes("loading={loading && loaded}"));

  assert.ok(adminPage.includes("type=\"error\""));
  assert.ok(adminPage.includes("onClick={reload}"));
  assert.ok(adminPage.includes("Thử lại"));
  assert.ok(adminPage.includes("function reload()"));

  assert.ok(adminPage.includes('import { TableEmpty } from "@/components/admin/antd/TableEmpty";'));
  assert.ok(adminPage.includes("<TableEmpty"));
  assert.ok(adminPage.includes('title="Không có dữ liệu để hiển thị"'));
  assert.ok(adminPage.includes('title="Không có yêu cầu tư vấn phù hợp"'));
  assert.ok(adminPage.includes('title="Chưa có yêu cầu tư vấn"'));

  assert.ok(adminPage.includes("current: page,"));
  assert.ok(adminPage.includes("pageSize: PAGE_SIZE,"));
  assert.ok(adminPage.includes("total,"));
  assert.ok(adminPage.includes("showSizeChanger: false,"));
  assert.ok(adminPage.includes("hideOnSinglePage: true,"));
  assert.ok(adminPage.includes("onChange: (next) => setPage(next),"));
  assert.ok(adminPage.includes("if (list.length === 0 && targetPage > 1 && meta.total > 0) {"));

  // 44px controls, visible focus ring and labelled controls.
  assert.ok((adminPage.match(/min-h-11/g) ?? []).length >= 5);
  assert.ok((adminPage.match(/minHeight: 44/g) ?? []).length >= 3);
  assert.ok(adminPage.includes("focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"));
  assert.ok(adminPage.includes('aria-label="Tìm theo tên, số điện thoại hoặc email"'));
  assert.ok(adminPage.includes('aria-label="Lọc theo trạng thái yêu cầu tư vấn"'));
  assert.ok(adminPage.includes("aria-label={`Chuyển ${row.name} sang ${STATUS_LABELS_VI[next]}`}"));
  assert.ok(adminPage.includes("aria-label={`Cập nhật yêu cầu tư vấn của ${row.name}`}"));
});

test("AdminShell exposes the /admin/chat-leads nav entry and search aliases without breaking shared nav wiring", () => {
  assert.ok(adminShell.includes("PhoneCall"));
  assert.match(
    adminShell,
    /href: "\/admin\/chat-leads",\s*label: "Lead tư vấn",\s*icon: PhoneCall,\s*group: "Khách hàng & bán hàng",\s*roles: \["ADMIN"\],/,
  );
  assert.ok(adminShell.includes('"/admin/chat-leads":'));
  assert.ok(adminShell.includes("const NAV_ITEMS: AdminNavItem[] = [...ADMIN_NAV_ITEMS, ...ADMIN_CRM_NAV_ITEMS];"));
  assert.ok(adminShell.includes("const ADMIN_CRM_NAV_ITEMS: AdminNavItem[] = ["));
  assert.ok(adminShell.includes('"/admin/opportunities":'));
  assert.ok(adminShell.includes('"/admin/waitlist":'));
  assert.ok(adminShell.includes('"/admin/loyalty":'));
});
