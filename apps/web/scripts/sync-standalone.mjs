import fs from "node:fs";
import path from "node:path";

const webRoot = path.resolve(import.meta.dirname, "..");
const standaloneWeb = path.join(webRoot, ".next", "standalone", "apps", "web");
const standaloneNext = path.join(standaloneWeb, ".next");
const staticSrc = path.join(webRoot, ".next", "static");
const publicSrc = path.join(webRoot, "public");

if (!fs.existsSync(standaloneWeb)) {
  console.log("[sync-standalone] No .next/standalone/apps/web directory found; skipping.");
  process.exit(0);
}

if (fs.existsSync(staticSrc)) {
  const staticDest = path.join(standaloneNext, "static");
  fs.rmSync(staticDest, { recursive: true, force: true });
  fs.mkdirSync(standaloneNext, { recursive: true });
  fs.cpSync(staticSrc, staticDest, { recursive: true });
}

if (fs.existsSync(publicSrc)) {
  const publicDest = path.join(standaloneWeb, "public");
  fs.rmSync(publicDest, { recursive: true, force: true });
  fs.cpSync(publicSrc, publicDest, { recursive: true });
}

console.log("[sync-standalone] Synced .next/static and public into .next/standalone/apps/web.");
