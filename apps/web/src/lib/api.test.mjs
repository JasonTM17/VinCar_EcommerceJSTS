import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";

const { createApiFetch, ApiError } = await import("./api.ts");

async function startServer(handler) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/api/v1`,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections?.();
      }),
  };
}

test("apiFetch sends JSON and parses the response", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      assert.equal(req.headers["content-type"], "application/json");
      assert.equal(body, JSON.stringify({ ok: true }));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const api = createApiFetch(`http://127.0.0.1:${port}/api/v1`);

  const result = await api("/ping", { method: "POST", body: JSON.stringify({ ok: true }) });
  assert.deepEqual(result, { status: "ok" });
  await new Promise((resolve) => server.close(resolve));
});

test("apiFetch throws on non-2xx responses", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(422, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Invalid input" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const api = createApiFetch(`http://127.0.0.1:${port}/api/v1`);

  await assert.rejects(() => api("/bad"), /API 422/);
  await new Promise((resolve) => server.close(resolve));
});

test("non-2xx JSON error body rejects with ApiError carrying the server message", async () => {
  const { url, close } = await startServer((_req, res) => {
    res.writeHead(422, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Invalid input", error: "Unprocessable Entity", statusCode: 422 }));
  });
  const api = createApiFetch(url);

  await assert.rejects(
    () => api("/bad"),
    (err) => {
      assert.ok(err instanceof ApiError, "expected an ApiError");
      assert.equal(err.status, 422);
      assert.match(err.message, /API 422/);
      assert.ok(err.message.includes("Invalid input"), `expected server message in: ${err.message}`);
      assert.deepEqual(err.details, {
        message: "Invalid input",
        error: "Unprocessable Entity",
        statusCode: 422,
      });
      return true;
    },
  );
  await close();
});

test("non-2xx JSON with string[] message joins every message", async () => {
  const { url, close } = await startServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        message: ["email must be an email", "password must be longer than 8 characters"],
        statusCode: 400,
      }),
    );
  });
  const api = createApiFetch(url);

  await assert.rejects(() => api("/register"), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 400);
    assert.match(err.message, /API 400/);
    assert.ok(err.message.includes("email must be an email"));
    assert.ok(err.message.includes("password must be longer than 8 characters"));
    return true;
  });
  await close();
});

test("non-2xx non-JSON body falls back to the raw text", async () => {
  const { url, close } = await startServer((_req, res) => {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("upstream exploded");
  });
  const api = createApiFetch(url);

  await assert.rejects(() => api("/boom"), (err) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 500);
    assert.match(err.message, /API 500: upstream exploded/);
    assert.equal(err.details, undefined);
    return true;
  });
  await close();
});

test("timeoutMs aborts a request that never responds", async () => {
  const { url, close } = await startServer(() => {
    // Intentionally never respond.
  });
  const api = createApiFetch(url);

  await assert.rejects(() => api("/hang", { timeoutMs: 50 }), /timeout/i);
  await close();
});

test("a caller-provided abort signal is chained and still aborts the request", async () => {
  const { url, close } = await startServer(() => {
    // Intentionally never respond.
  });
  const api = createApiFetch(url);
  const caller = new AbortController();
  const pending = api("/hang", { signal: caller.signal });
  caller.abort();

  await assert.rejects(() => pending, /abort/i);
  await close();
});
