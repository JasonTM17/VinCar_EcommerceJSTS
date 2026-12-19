import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const { default: manifest } = await import("../app/manifest.ts");
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function readAppFile(name) {
  return readFileSync(new URL(`../app/${name}`, import.meta.url));
}

function pngInfo(buffer) {
  assert.ok(buffer.subarray(0, 8).equals(pngSignature), "expected a valid PNG signature");
  assert.equal(buffer.toString("ascii", 12, 16), "IHDR", "expected the PNG IHDR chunk");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    colorType: buffer[25],
  };
}

function icoFrames(buffer) {
  assert.equal(buffer.readUInt16LE(0), 0, "ICO reserved field must be zero");
  assert.equal(buffer.readUInt16LE(2), 1, "expected an ICO icon resource");
  const count = buffer.readUInt16LE(4);
  assert.ok(count > 0, "ICO must contain at least one frame");

  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + index * 16;
    assert.ok(entry + 16 <= buffer.length, "ICO directory entry must be complete");
    const width = buffer[entry] || 256;
    const height = buffer[entry + 1] || 256;
    const length = buffer.readUInt32LE(entry + 8);
    const offset = buffer.readUInt32LE(entry + 12);
    assert.ok(length > 0, "ICO frame must not be empty");
    assert.ok(offset >= 6 + count * 16, "ICO frame must follow the directory");
    assert.ok(offset + length <= buffer.length, "ICO frame must fit inside the file");
    return { width, height };
  });
}

test("browser and Apple icons have real, platform-appropriate dimensions", () => {
  const browser = pngInfo(readAppFile("icon.png"));
  assert.deepEqual([browser.width, browser.height], [128, 128]);

  const apple = pngInfo(readAppFile("apple-icon.png"));
  assert.deepEqual([apple.width, apple.height], [180, 180]);
  assert.equal(apple.colorType, 2, "Apple touch icon must be flattened RGB without alpha");

  const frames = icoFrames(readAppFile("favicon.ico"))
    .map(({ width, height }) => ({ width, height }))
    .sort((a, b) => a.width - b.width);
  assert.deepEqual(frames, [
    { width: 16, height: 16 },
    { width: 32, height: 32 },
    { width: 48, height: 48 },
    { width: 64, height: 64 },
  ]);
});

test("Vietnamese PWA manifest resolves every icon at its declared size", () => {
  const value = manifest();
  assert.equal(value.id, "/");
  assert.equal(value.name, "Lạc Việt EV — Showroom Ô Tô Điện");
  assert.equal(value.short_name, "Lạc Việt");
  assert.equal(value.lang, "vi-VN");
  assert.equal(value.start_url, "/");
  assert.equal(value.scope, "/");
  assert.equal(value.display, "standalone");
  assert.equal(value.background_color, "#0B0B0C");
  assert.equal(value.theme_color, "#0B0B0C");
  assert.deepEqual(value.icons, [
    { src: "/assets/brand/lv-mark-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/assets/brand/lv-mark-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    {
      src: "/assets/brand/lv-mark-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ]);

  for (const icon of value.icons ?? []) {
    const match = /^(\d+)x(\d+)$/.exec(icon.sizes ?? "");
    assert.ok(match, `invalid icon size: ${icon.sizes}`);
    const info = pngInfo(readFileSync(new URL(`../../public${icon.src}`, import.meta.url)));
    assert.deepEqual([info.width, info.height], [Number(match[1]), Number(match[2])], icon.src);
    if (icon.purpose === "maskable") {
      assert.equal(info.colorType, 2, "maskable icon must have a full-bleed RGB background");
    }
  }
});

test("stale block-letter icon is gone and the above-the-fold header mark loads eagerly", () => {
  assert.equal(existsSync(new URL("../app/icon.svg", import.meta.url)), false);
  const header = readFileSync(new URL("../components/common/Header.tsx", import.meta.url), "utf8");
  const brandImage = header.match(/<img\s+src=\{BRAND_MARK_IMAGE\}[\s\S]*?\/>/)?.[0];
  assert.ok(brandImage, "header brand image must remain present");
  assert.match(brandImage, /loading="eager"/);
  assert.match(brandImage, /fetchPriority="high"/);
  assert.doesNotMatch(brandImage, /loading="lazy"/);
});
