/* eslint-disable */
// Regenerates apps/web/public/assets/videos/ev-intro-poster.webp from the
// intro film. Requires ffmpeg on PATH (e.g. `scoop install ffmpeg`).
//   node scripts/make-intro-poster.mjs [--seek 5]
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const seekArg = process.argv.indexOf("--seek");
const seek = seekArg > -1 ? Number(process.argv[seekArg + 1]) : 5;
const video = path.join(root, "public/assets/videos/ev-intro.mp4");
const poster = path.join(root, "public/assets/videos/ev-intro-poster.webp");

execFileSync(
  "ffmpeg",
  ["-y", "-v", "error", "-ss", String(seek), "-i", video, "-frames:v", "1", "-vf", "scale=1280:-1", "-q:v", "4", poster],
  { stdio: "inherit" },
);
console.log(`poster written: ${path.relative(root, poster)} (seek ${seek}s)`);
