import { syncStandalone } from "./sync-standalone.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const webRoot = path.resolve(import.meta.dirname, "..");
const serverEntry = path.join(webRoot, ".next", "standalone", "apps", "web", "server.js");

syncStandalone();

if (!fs.existsSync(serverEntry)) {
  console.error("[start-standalone] Missing standalone server.js. Run `pnpm --filter @autonova/web build` first.");
  process.exit(1);
}

const child = spawn(process.execPath, [serverEntry], {
  cwd: path.join(webRoot, ".next", "standalone"),
  stdio: "inherit",
  env: {
    ...process.env,
    HOSTNAME: process.env.HOSTNAME || "localhost",
    PORT: process.env.PORT || "3000",
  },
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
