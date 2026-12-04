const API = process.env.API_URL ?? "http://127.0.0.1:4000/api/v1";

// Per-request timeout so a hung API fails fast instead of blocking the script.
const REQUEST_TIMEOUT_MS = Number(process.env.E2E_REQUEST_TIMEOUT_MS ?? 15_000);

let pass = 0;
let fail = 0;
function check(name, cond, detail = "") {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${detail}`);
  }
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
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
}

const invalid = await call("/chat/messages", { method: "POST", body: { message: "   " } });
check("empty chat message rejected", invalid.status === 400, `${invalid.status} ${JSON.stringify(invalid.json).slice(0, 160)}`);

const first = await call("/chat/messages", {
  method: "POST",
  body: { message: "Tư vấn xe dưới 700 triệu cho gia đình", pageContext: "/" },
});
check("chat message creates session", [200, 201].includes(first.status) && typeof first.json.sessionId === "string", JSON.stringify(first.json).slice(0, 300));
check("assistant answer is grounded in price data", first.json?.message?.role === "ASSISTANT" && /700\.000\.000|700 triệu|Giá|giá/.test(first.json?.message?.content ?? ""), first.json?.message?.content);
check("chat response has suggestions and actions", Array.isArray(first.json?.suggestions) && first.json.suggestions.length > 0 && Array.isArray(first.json?.actions), JSON.stringify(first.json).slice(0, 300));
check("chat response returns compact vehicles", Array.isArray(first.json?.vehicles) && first.json.vehicles.length > 0 && typeof first.json.vehicles[0].priceFromVnd === "string", JSON.stringify(first.json?.vehicles).slice(0, 300));

const sessionId = first.json.sessionId;
const contextual = await call("/chat/messages", {
  method: "POST",
  body: { sessionId, message: "Mẫu này chạy được bao xa?", pageContext: "/vehicles/lv-7-mpv" },
});
check("page context grounds follow-up model answer", [200, 201].includes(contextual.status) && /(LV-7 MPV|VF 9)/i.test(contextual.json?.message?.content ?? ""), contextual.json?.message?.content);

const history = await call(`/chat/sessions/${sessionId}/messages`);
check("chat history is bounded and chronological", history.status === 200 && history.json.messages.length >= 4 && history.json.messages[0].role === "USER", JSON.stringify(history.json).slice(0, 300));
check("history contains assistant metadata", !!history.json.messages.find((message) => message.role === "ASSISTANT" && message.metadata?.intent), JSON.stringify(history.json.messages?.[1]?.metadata));

const removed = await call(`/chat/sessions/${sessionId}`, { method: "DELETE" });
check("chat session can be deleted", removed.status === 200 && removed.json.deleted === true, JSON.stringify(removingJson(removed)));
const afterDelete = await call(`/chat/sessions/${sessionId}/messages`);
check("deleted chat history is inaccessible", afterDelete.status === 200 && afterDelete.json.messages.length === 0, JSON.stringify(afterDelete.json));

function removingJson(result) {
  return result.json;
}

console.log(`RESULT: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
