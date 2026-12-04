const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";

// Per-request timeout so a hung API fails fast instead of blocking the script.
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);
let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  if (cond) { pass++; console.log(`PASS  ${name}`); } else { fail++; console.log(`FAIL  ${name} ${detail}`); }
}
async function call(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    const reason = err?.cause?.message ?? err?.message ?? String(err);
    throw new Error(`e2e request failed: ${method} ${API}${path} (timeout ${REQUEST_TIMEOUT_MS}ms): ${reason}`);
  }
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}
async function login(email, password) {
  const res = await call("/auth/login", { method: "POST", body: { email, password } });
  return res.json.token;
}

const customerA = await login("customer@autonova.local", "Customer123!");
const customerBLogin = await call("/auth/register", { method: "POST", body: { email: `chat-b-${Date.now()}@example.com`, password: "Password123!", name: "Chat B" } });
const customerB = customerBLogin.json.token;
const admin = await login("admin@autonova.local", "Admin123!");
check("test identities authenticate", Boolean(customerA && customerB && admin));

// A published e2e page is indexable and would be cited to chat users, so sweep
// leftovers from earlier runs before creating this run's page.
async function sweepE2ePages() {
  const list = await call("/admin/cms/pages?status=PUBLISHED&limit=50", { token: admin });
  const pages = Array.isArray(list.json?.data) ? list.json.data : [];
  for (const page of pages) {
    if (typeof page.slug === "string" && page.slug.startsWith("e2e-")) {
      await call(`/admin/cms/pages/${page.id}/unpublish`, { method: "POST", token: admin });
    }
  }
}
await sweepE2ePages();

// Chatbot ownership, persistence and deterministic catalog answer
const chat = await call("/chat/messages", { method: "POST", token: customerA, body: { message: "LV-Sport GT giá bao nhiêu và chạy được bao xa?", pageContext: "/vehicles/lv-sport-gt" } });
check("chat answer is grounded in VF 7 catalog", chat.status === 201 && /(LV-Sport GT|VF 7)/i.test(chat.json.message?.content ?? "") && Array.isArray(chat.json.actions), JSON.stringify(chat.json).slice(0, 300));
const sessionId = chat.json.sessionId;
const messages = await call(`/chat/sessions/${sessionId}/messages`, { token: customerA });
check("chat history persists user and assistant messages", messages.status === 200 && messages.json.messages?.length === 2, JSON.stringify(messages.json).slice(0, 250));
const foreignRead = await call(`/chat/sessions/${sessionId}/messages`, { token: customerB });
check("other customer cannot read chat history", foreignRead.status === 200 && foreignRead.json.messages?.length === 0, JSON.stringify(foreignRead.json));
const foreignDelete = await call(`/chat/sessions/${sessionId}`, { method: "DELETE", token: customerB });
check("other customer cannot delete chat session", foreignDelete.status === 200 && foreignDelete.json.deleted === false, JSON.stringify(foreignDelete.json));
const malformed = await call("/chat/messages", { method: "POST", body: { message: "" } });
check("blank chat message rejected", malformed.status === 400, String(malformed.status));

// CMS role guard, draft/publish isolation, revisions and SSE readiness
const forbidden = await call("/admin/cms/pages", { token: customerA });
check("customer cannot access CMS admin", forbidden.status === 403, String(forbidden.status));
const slug = `e2e-${Date.now()}`;
const initialBlocks = [
  { type: "hero", eyebrow: "E2E", title: "Trang kiểm thử", subtitle: "Bản một", description: "Nội dung publish đầu tiên", vehicleSlug: "lv-sport-gt", image: "/assets/cars/hero-transparent/lv-sport-gt.webp", primaryCta: { label: "Xem xe", href: "/vehicles/lv-sport-gt" } },
  { type: "rich-text", heading: "An toàn", text: "Nội dung đã kiểm soát" },
];
const created = await call("/admin/cms/pages", { method: "POST", token: admin, body: { slug, title: "Trang E2E", seoTitle: "SEO v1", seoDescription: "Mô tả v1", blocks: initialBlocks } });
check("admin creates CMS page", created.status === 201 && created.json.slug === slug, JSON.stringify(created.json).slice(0, 250));
const pageId = created.json.id;
const beforePublish = await call(`/cms/pages/${slug}`);
check("draft page is not public", beforePublish.status === 404, String(beforePublish.status));
const published = await call(`/admin/cms/pages/${pageId}/publish`, { method: "POST", token: admin });
check("admin publishes CMS page", published.status === 201 || published.status === 200, JSON.stringify(published.json).slice(0, 200));
const publicV1 = await call(`/cms/pages/${slug}`);
check("published CMS page is public", publicV1.status === 200 && publicV1.json.title === "Trang E2E" && publicV1.json.publishedVersion === 1, JSON.stringify(publicV1.json).slice(0, 250));

const draftV2Blocks = [{ ...initialBlocks[0], title: "Bản nháp chưa publish" }, initialBlocks[1]];
const draft = await call(`/admin/cms/pages/${pageId}`, { method: "PATCH", token: admin, body: { title: "Trang E2E v2", seoTitle: "SEO v2", blocks: draftV2Blocks, note: "update draft" } });
check("admin saves a new draft revision", (draft.status === 200 || draft.status === 201) && draft.json.page?.title === "Trang E2E v2", JSON.stringify(draft.json).slice(0, 250));
const publicAfterDraft = await call(`/cms/pages/${slug}`);
check("public page still serves immutable published revision", publicAfterDraft.json.title === "Trang E2E" && publicAfterDraft.json.seoTitle === "SEO v1", JSON.stringify(publicAfterDraft.json).slice(0, 250));
const publishV2 = await call(`/admin/cms/pages/${pageId}/publish`, { method: "POST", token: admin });
check("second publish creates new published version", publishV2.json.publishedVersion === 2, JSON.stringify(publishV2.json).slice(0, 200));
const publicV2 = await call(`/cms/pages/${slug}`);
check("public page updates only after publish", publicV2.json.title === "Trang E2E v2" && publicV2.json.seoTitle === "SEO v2", JSON.stringify(publicV2.json).slice(0, 250));
const revisions = await call(`/admin/cms/pages/${pageId}/revisions`, { token: admin });
check("revision history is retained", revisions.status === 200 && revisions.json.data?.length >= 2, JSON.stringify(revisions.json).slice(0, 250));

const sse = await fetch(`${API}/cms/events`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
check("CMS SSE stream opens", sse.status === 200 && (sse.headers.get("content-type") ?? "").includes("text/event-stream"), `${sse.status} ${sse.headers.get("content-type")}`);
if (sse.body) {
  const reader = sse.body.getReader();
  try {
    const first = await reader.read();
    const text = new TextDecoder().decode(first.value ?? new Uint8Array());
    check("CMS SSE sends ready event", text.includes("ready"), text.slice(0, 160));
  } catch (err) {
    check("CMS SSE sends ready event", false, `stream read failed (timeout ${REQUEST_TIMEOUT_MS}ms): ${err?.cause?.message ?? err?.message ?? err}`);
  } finally {
    await reader.cancel().catch(() => {});
  }
} else check("CMS SSE sends ready event", false, "missing body");

// Teardown: the e2e page must not leak into the public surface — published
// e2e-* pages would otherwise sit in GET /cms/pages and the storefront sitemap.
const archived = await call(`/admin/cms/pages/${pageId}/archive`, { method: "POST", token: admin });
check("teardown archives the e2e CMS page", archived.status === 200 || archived.status === 201, JSON.stringify(archived.json).slice(0, 200));
const publicArchived = await call(`/cms/pages/${slug}`);
check("archived page leaves the public surface", publicArchived.status === 404, String(publicArchived.status));

const deleted = await call(`/chat/sessions/${sessionId}`, { method: "DELETE", token: customerA });
check("owner can delete chat session", deleted.status === 200 && deleted.json.deleted === true, JSON.stringify(deleted.json));

console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
