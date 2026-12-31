import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const pageSource = readFileSync(new URL("../app/admin/emails/page.tsx", import.meta.url), "utf8");
const navSource = readFileSync(new URL("../components/admin/admin-nav.ts", import.meta.url), "utf8");
const shellSource = readFileSync(new URL("../components/admin/AdminShell.tsx", import.meta.url), "utf8");

test("admin email center exposes analytics, outbox retry, template preview and test send", () => {
  assert.match(pageSource, /\/admin\/emails\/analytics\?days=\$\{analyticsDays\}/);
  assert.match(pageSource, /\/admin\/emails\/templates/);
  assert.match(pageSource, /\/admin\/emails\/preview/);
  assert.match(pageSource, /\/admin\/emails\/test-send/);
  assert.match(pageSource, /\/admin\/emails\/outbox\?\$\{params\.toString\(\)\}/);
  assert.match(pageSource, /\/admin\/emails\/outbox\/\$\{encodeURIComponent\(id\)\}\/retry/);
  assert.match(pageSource, /\/admin\/emails\/outbox\/retry-failed/);
  assert.match(pageSource, /apiErrorMessageVi\(error\)/);
  assert.match(pageSource, /TableEmpty/);
  assert.match(pageSource, /aria-hidden=\{analyticsLoading\}/);
  assert.match(pageSource, /StatusDotChip/);
  assert.match(pageSource, /focus-visible:ring-2 focus-visible:ring-\[#3b9dff\]/);
});

test("email preview iframe is sandboxed and the page never uses raw HTML injection or native dialogs", () => {
  assert.match(pageSource, /<iframe[\s\S]*sandbox=""/);
  assert.match(pageSource, /srcDoc=\{preview\.html\}/);
  assert.match(pageSource, /title="Xem trước email"/);
  assert.equal(pageSource.includes("dangerouslySetInnerHTML"), false);
  assert.equal(/window\.(alert|confirm|prompt)/.test(pageSource), false);
  assert.match(pageSource, /EMAIL_PATTERN/);
  assert.match(pageSource, /min-h-11/);
});

test("admin navigation includes the Email center entry and search aliases", () => {
  assert.match(navSource, /\bMail\b/);
  assert.match(navSource, /href: "\/admin\/emails", label: "Email", icon: Mail/);
  assert.match(shellSource, /"\/admin\/emails": "email mail thu outbox/);
});
