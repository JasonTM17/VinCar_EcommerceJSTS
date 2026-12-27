import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "node:path";
import { applySeedEnv, parseSeedEnv, loadSeedEnvFiles } from "./seed-env.mjs";

test("parseSeedEnv keeps SEED_ keys and ignores everything else", () => {
  const parsed = parseSeedEnv(
    [
      "# comment",
      "",
      "SEED_API_URL=https://api.example/api/v1",
      "SEED_ADMIN_EMAIL=demo@example.local",
      "DATABASE_URL=postgresql://user:pass@host/db",
      "RENDER_API_KEY=secret-token",
      "SEED_DRY_RUN=true",
    ].join("\n"),
  );
  assert.deepEqual(parsed, {
    SEED_API_URL: "https://api.example/api/v1",
    SEED_ADMIN_EMAIL: "demo@example.local",
    SEED_DRY_RUN: "true",
  });
});

test("parseSeedEnv handles export, quotes, comments and CRLF", () => {
  const text = [
    "export SEED_ADMIN_PASSWORD='pass#not-a-comment'",
    'SEED_NAME="quoted value"',
    "SEED_PLAIN=value with spaces   # trailing comment",
    "SEED_EMPTY=",
    "  SEED_INDENTED = padded  ",
    "",
  ].join("\r\n");
  const parsed = parseSeedEnv(text);
  assert.equal(parsed.SEED_ADMIN_PASSWORD, "pass#not-a-comment");
  assert.equal(parsed.SEED_NAME, "quoted value");
  assert.equal(parsed.SEED_PLAIN, "value with spaces");
  assert.equal(parsed.SEED_EMPTY, "");
  assert.equal(parsed.SEED_INDENTED, "padded");
});

test("parseSeedEnv ignores malformed lines and non-SEED keys", () => {
  const parsed = parseSeedEnv("not an assignment\nSEED_OK=1\nPASSWORD=2\n");
  assert.deepEqual(parsed, { SEED_OK: "1" });
});

test("applySeedEnv fills missing keys and never overrides an existing value", () => {
  const env = { SEED_API_URL: "http://localhost:4000/api/v1" };
  const applied = applySeedEnv({ SEED_API_URL: "https://prod/api/v1", SEED_SCALE: "2" }, env);
  assert.deepEqual(applied, ["SEED_SCALE"]);
  assert.equal(env.SEED_API_URL, "http://localhost:4000/api/v1");
  assert.equal(env.SEED_SCALE, "2");
});

test("loadSeedEnvFiles skips missing files and reports supplied keys", () => {
  const root = process.cwd();
  const seedPath = resolve(root, ".env.seed");
  const envPath = resolve(root, ".env");
  const files = {
    [seedPath]: "SEED_ADMIN_EMAIL=a@example.local\nDATABASE_URL=postgresql://secret\n",
    [envPath]: "RENDER_API_KEY=token\nSEED_ADMIN_EMAIL=ignored@example.local\n",
  };
  const fakeFs = {
    existsSync: (path) => path in files,
    readFileSync: (path) => files[path],
  };
  const env = {};
  const used = loadSeedEnvFiles({
    root,
    files: [".env.seed", ".env", "apps/api/.env"],
    env,
    fs: fakeFs,
  });
  assert.deepEqual(used.map((entry) => [entry.file, entry.keys]), [
    [".env.seed", 1],
    [".env", 0],
  ]);
  assert.equal(env.SEED_ADMIN_EMAIL, "a@example.local");
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.RENDER_API_KEY, undefined);
  assert.equal(env.SEED_API_URL, undefined);
});

