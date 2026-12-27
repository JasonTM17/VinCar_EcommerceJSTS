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

const admin = await login("admin@autonova.local", "Admin123!");
const customer = await login("customer@autonova.local", "Customer123!");
check("test identities authenticate", Boolean(admin && customer));

async function setFlag(key, enabled) {
  const res = await call(`/admin/feature-flags/${key}`, { method: "PATCH", token: admin, body: { enabled } });
  return res.status === 200 && res.json?.enabled === enabled;
}

// Unpublishes every leftover e2e-rag-* page so each run leaves the knowledge
// base clean — the chatbot would otherwise keep citing a fake offer.
async function sweepE2eRagPages() {
  const list = await call("/admin/cms/pages?status=PUBLISHED&limit=50", { token: admin });
  const pages = Array.isArray(list.json?.data) ? list.json.data : [];
  for (const page of pages) {
    if (typeof page.slug === "string" && page.slug.startsWith("e2e-rag-")) {
      await call(`/admin/cms/pages/${page.id}/unpublish`, { method: "POST", token: admin });
    }
  }
}

let e2ePageId = null;
const initialFlags = {
  RAG_CHAT_ENABLED: true,
  RAG_ADMIN_ASSISTANT_ENABLED: true,
};

try {
  // 1. Feature flags are admin-only surfaces.
  const flagsForbidden = await call("/admin/feature-flags", { token: customer });
  check("customer cannot list feature flags", flagsForbidden.status === 403, String(flagsForbidden.status));
  const flags = await call("/admin/feature-flags", { token: admin });
  const flagList = Array.isArray(flags.json) ? flags.json : [];
  for (const key of Object.keys(initialFlags)) {
    const found = flagList.find((flag) => flag.key === key);
    if (found && typeof found.enabled === "boolean") initialFlags[key] = found.enabled;
  }
  const flagKeys = flagList.map((flag) => flag.key);
  check(
    "admin lists both RAG feature flags",
    flags.status === 200 && flagKeys.includes("RAG_CHAT_ENABLED") && flagKeys.includes("RAG_ADMIN_ASSISTANT_ENABLED"),
    JSON.stringify(flags.json).slice(0, 200),
  );
  const ragStatusForbidden = await call("/admin/rag/status", { token: customer });
  check("customer cannot read RAG index status", ragStatusForbidden.status === 403, String(ragStatusForbidden.status));

  // 1b. The PUBLIC flags mirror: anonymous-readable, key+enabled only, and it
  // tracks admin toggles — this is the contract the storefront gates rely on.
  const publicFlagsAnon = await call("/feature-flags");
  check(
    "public GET /feature-flags is anonymous 200 with key+enabled only",
    publicFlagsAnon.status === 200 &&
      Array.isArray(publicFlagsAnon.json) &&
      publicFlagsAnon.json.every((f) => Object.keys(f).sort().join(",") === "enabled,key"),
    JSON.stringify(publicFlagsAnon.json).slice(0, 200),
  );
  check("RAG chat flag turns off", await setFlag("RAG_CHAT_ENABLED", false));
  const publicAfterOff = await call("/feature-flags");
  const chatFlagRow = Array.isArray(publicAfterOff.json) ? publicAfterOff.json.find((f) => f.key === "RAG_CHAT_ENABLED") : null;
  check("public mirror reflects the flag toggle", publicAfterOff.status === 200 && chatFlagRow?.enabled === false, JSON.stringify(chatFlagRow));
  check("RAG chat flag turns back on", await setFlag("RAG_CHAT_ENABLED", true));

  // 2. Baseline: flag OFF keeps the deterministic rule-based chatbot.
  check("RAG chat flag turns off (baseline)", await setFlag("RAG_CHAT_ENABLED", false));
  const legacy = await call("/chat/messages", { method: "POST", body: { message: "Bảo hành pin xe điện như thế nào?" } });
  check(
    "flag off keeps the deterministic reply without citations",
    legacy.status === 201 && typeof legacy.json.message?.content === "string" && legacy.json.citations === undefined,
    JSON.stringify(legacy.json).slice(0, 220),
  );

  // 3. Turn RAG on and publish a brand-new CMS knowledge page (CMS Live).
  check("RAG chat flag turns on", await setFlag("RAG_CHAT_ENABLED", true));
  const marker = `rag-e2e-${Date.now()}`;
  const slug = `e2e-rag-${Date.now()}`;
  const created = await call("/admin/cms/pages", {
    method: "POST",
    token: admin,
    body: {
      slug,
      title: "Ưu đãi đặt cọc E2E",
      blocks: [
        {
          type: "hero",
          eyebrow: "Ưu đãi",
          title: `Chương trình ưu đãi ${marker}`,
          subtitle: "Dành cho khách đặt cọc trong tháng này",
          description: "Khách đặt cọc trong tháng này được tặng gói sạc miễn phí tại nhà trong 12 tháng.",
          vehicleSlug: "lv-sport-gt",
          image: "/assets/cars/hero-transparent/lv-sport-gt.webp",
          primaryCta: { label: "Đặt cọc", href: "/configurator" },
        },
        {
          type: "rich-text",
          heading: `Chương trình ưu đãi ${marker}`,
          text: `Theo chương trình ưu đãi ${marker}, khách hàng đặt cọc trong tháng này được tặng gói sạc miễn phí tại nhà trong 12 tháng cùng ưu đãi thuê pin 0 đồng.`,
        },
      ],
    },
  });
  check("admin creates a fresh knowledge page", created.status === 201, JSON.stringify(created.json).slice(0, 200));
  e2ePageId = created.json.id;
  const published = await call(`/admin/cms/pages/${e2ePageId}/publish`, { method: "POST", token: admin });
  check("fresh knowledge page is published", published.status === 201 || published.status === 200, JSON.stringify(published.json).slice(0, 200));

  // 4. The chatbot must ground its answer in the just-published page,
  //    with a citation pointing back to it (bounded wait for the async index).
  const question = `Chương trình ưu đãi ${marker} gồm những gì?`;
  let grounded = null;
  for (let attempt = 0; attempt < 8 && !grounded; attempt++) {
    const res = await call("/chat/messages", { method: "POST", body: { message: question } });
    const content = res.json?.message?.content ?? "";
    const cited = Array.isArray(res.json?.citations) && res.json.citations.some((citation) => citation.sourceKey === slug);
    if (res.status === 201 && cited && /sạc miễn phí/i.test(content)) grounded = res;
    else await new Promise((resolve) => setTimeout(resolve, 400));
  }
  check(
    "chatbot answers from the just-published CMS page (CMS Live)",
    Boolean(grounded),
    grounded ? "" : "no grounded citation after bounded retries",
  );
  if (grounded) {
    check(
      "citation links back to the published page",
      grounded.json.citations.some((citation) => citation.href === `/cms/${slug}` && citation.title === "Ưu đãi đặt cọc E2E"),
      JSON.stringify(grounded.json.citations).slice(0, 220),
    );
    const history = await call(`/chat/sessions/${grounded.json.sessionId}/messages`, {});
    const assistant = Array.isArray(history.json?.messages) ? history.json.messages[1] : null;
    check(
      "rag mode and citations persist in chat history",
      history.status === 200 && assistant?.metadata?.mode === "rag" && Array.isArray(assistant?.metadata?.citations),
      JSON.stringify(history.json).slice(0, 240),
    );
  }

  // 5. Flag OFF again must restore the legacy behaviour for the same question.
  check("RAG chat flag turns off again", await setFlag("RAG_CHAT_ENABLED", false));
  const legacyAgain = await call("/chat/messages", { method: "POST", body: { message: question } });
  check(
    "same question now gets the legacy reply without citations",
    legacyAgain.status === 201 && legacyAgain.json.citations === undefined,
    JSON.stringify(legacyAgain.json).slice(0, 220),
  );

  // 6. Index status and manual rebuild are admin-only.
  const status = await call("/admin/rag/status", { token: admin });
  const cmsDocs = Array.isArray(status.json?.documents)
    ? status.json.documents.find((entry) => entry.sourceType === "cms")
    : null;
  check(
    "rag status reports the CMS documents",
    status.status === 200 && (cmsDocs?.count ?? 0) >= 1 && status.json.chunks > 0,
    JSON.stringify(status.json).slice(0, 220),
  );
  const reindexed = await call("/admin/rag/reindex", { method: "POST", token: admin });
  check("manual reindex succeeds", reindexed.status === 201 && reindexed.json.chunks > 0, JSON.stringify(reindexed.json).slice(0, 200));

  // 7. Admin assistant: authz first, then a grounded consult with snapshot.
  const consultForbidden = await call("/admin/assistant/consult", { method: "POST", token: customer, body: { question: "Doanh thu?" } });
  check("customer cannot use the admin assistant", consultForbidden.status === 403, String(consultForbidden.status));

  check("assistant flag turns on", await setFlag("RAG_ADMIN_ASSISTANT_ENABLED", true));
  const consult = await call("/admin/assistant/consult", {
    method: "POST",
    token: admin,
    body: { question: "Nên theo dõi những rủi ro tồn kho và hoàn cọc nào?" },
  });
  check(
    "assistant consults with a snapshot-backed answer",
    consult.status === 201 &&
      typeof consult.json?.answer === "string" &&
      consult.json.answer.length > 0 &&
      typeof consult.json?.snapshot?.orderCount === "number" &&
      (consult.json.mode === "llm" || consult.json.mode === "extractive"),
    JSON.stringify(consult.json).slice(0, 300),
  );
  const consults = await call("/admin/assistant/consults", { token: admin });
  check(
    "consult history records the question",
    consults.status === 200 && Array.isArray(consults.json) && consults.json.some((row) => /tồn kho/.test(row.question ?? "")),
    JSON.stringify(consults.json).slice(0, 240),
  );
  const badConsult = await call("/admin/assistant/consult", { method: "POST", token: admin, body: { question: "   " } });
  check("blank consult question is rejected", badConsult.status === 400, String(badConsult.status));
} finally {
  // Restore initial flag states and keep the knowledge base clean (e2e page
  // unpublished) even when a check above failed.
  if (e2ePageId) {
    try { await call(`/admin/cms/pages/${e2ePageId}/unpublish`, { method: "POST", token: admin }); } catch { /* best effort */ }
  }
  try { await sweepE2eRagPages(); } catch { /* best effort */ }
  try { await setFlag("RAG_CHAT_ENABLED", initialFlags.RAG_CHAT_ENABLED); } catch { /* best effort */ }
  try { await setFlag("RAG_ADMIN_ASSISTANT_ENABLED", initialFlags.RAG_ADMIN_ASSISTANT_ENABLED); } catch { /* best effort */ }
}

console.log(`RESULT: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
