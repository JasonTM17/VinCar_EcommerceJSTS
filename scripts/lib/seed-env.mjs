/**
 * Env-file handling for the production seeders.
 *
 * Only keys whose name starts with `SEED_` are read, so pointing the loader at
 * the repository `.env` (which may hold deploy tokens) or at
 * `apps/api/.env` (a database URL) never pulls unrelated secrets into the
 * process. Nothing here logs a value.
 */
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

const KEY_PATTERN = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;

function unquote(raw) {
  const value = raw.trim();
  const quoted = /^(['"])([\s\S]*?)\1/.exec(value);
  if (!quoted) return value.replace(/\s+#.*$/, "").trim();
  const body = quoted[2];
  if (quoted[1] === '"') {
    return body.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
  return body;
}

/**
 * Parse `.env` text into an object of `SEED_*` keys.
 *
 * Supports `KEY=value`, `export KEY=value`, single/double quotes, inline
 * `# comment` after an unquoted value, CRLF and blank/comment lines.
 */
export function parseSeedEnv(text, { prefix = "SEED_" } = {}) {
  const out = {};
  for (const line of String(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = KEY_PATTERN.exec(trimmed);
    if (!match) continue;
    const key = match[1];
    if (!key.startsWith(prefix)) continue;
    out[key] = unquote(match[2]);
  }
  return out;
}

/**
 * Copy parsed keys into `env`, never replacing a value the caller already set
 * (so an explicit shell variable or CLI flag wins over the file).
 * Returns the keys that were applied.
 */
export function applySeedEnv(parsed, env) {
  const applied = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] !== undefined && env[key] !== "") continue;
    env[key] = value;
    applied.push(key);
  }
  return applied;
}

/**
 * Read the first applicable env files in order, applying only missing SEED_*
 * keys. Returns one entry per existing file; `keys` is how many values it
 * actually supplied (0 when the shell already had them).
 */
export function loadSeedEnvFiles({ root, files, env, fs = { existsSync, readFileSync } }) {
  const used = [];
  for (const file of files) {
    const path = isAbsolute(file) ? file : resolve(root, file);
    if (!fs.existsSync(path)) continue;
    const applied = applySeedEnv(parseSeedEnv(fs.readFileSync(path, "utf8")), env);
    used.push({ file, path, keys: applied.length });
  }
  return used;
}

