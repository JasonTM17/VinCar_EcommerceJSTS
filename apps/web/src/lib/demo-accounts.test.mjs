import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DEMO_ACCOUNTS, demoAccountsVisible, demoLoginDestination } from "./demo-accounts.ts";

test("demo accounts cover the documented roles with unique ids and safe destinations", () => {
  const roles = new Set(DEMO_ACCOUNTS.map((account) => account.role));
  assert.ok(roles.has("ADMIN"));
  assert.ok(roles.has("DEALER_MANAGER"));
  assert.ok(roles.has("SELLER"));
  assert.ok(roles.has("CUSTOMER"));
  assert.equal(new Set(DEMO_ACCOUNTS.map((account) => account.id)).size, DEMO_ACCOUNTS.length);
  assert.equal(new Set(DEMO_ACCOUNTS.map((account) => account.email)).size, DEMO_ACCOUNTS.length);
  const admin = DEMO_ACCOUNTS.find((account) => account.id === "admin");
  assert.equal(admin?.email, "admin@autonova.local");
  assert.equal(admin?.password, "Admin123!");
  assert.equal(admin?.destination, "/admin");
  const customer = DEMO_ACCOUNTS.find((account) => account.id === "customer");
  assert.equal(customer?.email, "customer@autonova.local");
  assert.equal(customer?.password, "Customer123!");
  for (const account of DEMO_ACCOUNTS) {
    assert.match(account.email, /@autonova\.local$/);
    assert.ok(account.destination.startsWith("/") && !account.destination.startsWith("//"));
  }
});

test("demo panel visibility defaults on but can be disabled by env", () => {
  assert.equal(demoAccountsVisible(undefined), true);
  assert.equal(demoAccountsVisible("true"), true);
  assert.equal(demoAccountsVisible("1"), true);
  assert.equal(demoAccountsVisible("false"), false);
});

test("demo destination respects only safe internal next paths", () => {
  const account = DEMO_ACCOUNTS.find((entry) => entry.id === "admin");
  assert.ok(account);
  assert.equal(demoLoginDestination(account, "/cart"), "/cart");
  assert.equal(demoLoginDestination(account, "/admin/finance"), "/admin/finance");
  assert.equal(demoLoginDestination(account, "https://evil.example"), "/admin");
  assert.equal(demoLoginDestination(account, "//evil.example"), "/admin");
  assert.equal(demoLoginDestination(account, "javascript:alert(1)"), "/admin");
  for (const payload of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\\evil.example", "/\\evil.example"]) {
    assert.equal(demoLoginDestination(account, payload), "/admin", `blocked ${JSON.stringify(payload)}`);
  }
  assert.equal(demoLoginDestination(account, null), "/admin");
});

test("safe internal path validator rejects control-character and protocol-relative redirects", async () => {
  const { isSafeInternalPath } = await import("./formatters.ts");
  for (const safe of ["/", "/admin", "/cart?next=1#top", "/vehicles/lv-5-suv"]) {
    assert.equal(isSafeInternalPath(safe), true, safe);
  }
  for (const bad of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\\evil.example", "https://evil.example", "javascript:alert(1)", "", null, undefined]) {
    assert.equal(isSafeInternalPath(bad), false, String(bad));
  }
});

test("login page renders the demo account panel with quick-login and a11y contracts", () => {
  const source = readFileSync(new URL("../app/(storefront)/login/page.tsx", import.meta.url), "utf8");
  assert.match(source, /import \{ DEMO_ACCOUNTS, demoAccountsVisible, demoLoginDestination \} from "@\/lib\/demo-accounts"/);
  assert.match(source, /const showDemoAccounts = demoAccountsVisible\(\)/);
  assert.match(source, /aria-label="Tài khoản demo"/);
  assert.match(source, /Bấm để đăng nhập nhanh/);
  assert.match(source, /showDemoAccounts && mode === "login"/);
  assert.match(source, /aria-label=\{`Đăng nhập nhanh \$\{account\.roleLabel\}/);
  assert.match(source, /focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-\[#0066CC\]/);
  assert.match(source, /min-h-11/);
});

test("demo credentials displayed on login match the documented demo accounts", () => {
  const docs = readFileSync(new URL("../../../../docs/demo-accounts.md", import.meta.url), "utf8");
  for (const account of DEMO_ACCOUNTS) {
    assert.ok(docs.includes(`\`${account.email}\``), `missing documented email ${account.email}`);
    assert.ok(docs.includes(`\`${account.password}\``), `missing documented password ${account.password}`);
  }
});
