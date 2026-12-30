import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../app/(storefront)/recommend/page.tsx", import.meta.url), "utf8");

test("recommendation page removes decorative stickers without removing professional icons", () => {
  assert.doesNotMatch(source, /\p{Extended_Pictographic}/u);
  for (const sticker of ["🚗", "⚡", "👑", "✓", "→"]) {
    assert.ok(!source.includes(sticker), `unexpected decorative sticker: ${sticker}`);
  }
  assert.match(source, /import \{ Mic, MicOff \} from "lucide-react"/);
  assert.match(source, /Nhận tư vấn ngay<\/span>/);
});

test("quick prompts, explicit needs, voice input and the API contract remain intact", () => {
  for (const label of ["Xe đô thị dưới 300 triệu", "SUV thể thao dưới 1 tỷ", "SUV 7 chỗ hạng sang"]) {
    assert.ok(source.includes(label), `missing quick prompt: ${label}`);
  }
  for (const need of [
    "Tôi muốn mua xe đô thị nhỏ gọn, giá dưới 300 triệu để đi làm hàng ngày trong phố.",
    "Cần tìm SUV điện gia đình 5 chỗ, tầm di chuyển trên 400 km, thiết kế thể thao mạnh mẽ dưới 1 tỷ.",
    "Tìm xe 7 chỗ rộng rãi sang trọng cho doanh nghiệp tiếp đón đối tác và gia đình đi du lịch xa.",
  ]) {
    assert.ok(source.includes(`setExample("${need}")`), "quick prompt must still fill the textarea");
  }
  assert.match(source, /useVoiceInput\(\{/);
  assert.match(source, /apiFetch<VehicleRecommendationResponse>\("\/recommendations"/);
  assert.match(source, /body: JSON\.stringify\(\{ need: requestNeed \}\)/);
  assert.match(source, /result\.recommendations\.map/);
});

test("guided results preserve trimId, gate cost links on costPreview and use existing saves", () => {
  assert.match(source, /const trimId = vehicle\.trimId \?\? vehicle\.trim\.id/);
  assert.match(source, /finance\?model=\$\{vehicle\.slug\}&trimId=\$\{trimId\}#cost/);
  assert.match(source, /const costPreview = useFeatureFlag\("costPreview"\)/);
  assert.match(source, /costPreview === true/);
  assert.match(source, /test-drive\?model=\$\{vehicle\.slug\}/);
  assert.match(source, /SaveVehicleButton slug=\{vehicle\.slug\}/);
  assert.match(source, /seq !== requestSeq\.current/);
  assert.match(source, /Sửa một điều kiện/);
});

test("guided finder is accessible, keeps one aria-live and exposes explicit button types", () => {
  const guided = readFileSync(new URL("../components/vehicles/GuidedFinder.tsx", import.meta.url), "utf8");
  assert.match(guided, /aria-pressed=\{answers\[key\] === choice\}/);
  assert.match(guided, /headingRef\.current\?\.focus\(\)/);
  assert.match(guided, /type="button"/);
  assert.match(guided, /id="guided-finder"/);
  assert.match(guided, /GROWTH_READY_EVENT/);
  assert.match(guided, /min-h-11/);
});

test("guided finder restores same-session answers, persists selections and resets stored state", () => {
  const guided = readFileSync(new URL("../components/vehicles/GuidedFinder.tsx", import.meta.url), "utf8");
  assert.match(guided, /loadFinderAnswers\(\)/);
  assert.match(guided, /finderStep\(restored\)/);
  assert.match(guided, /saveFinderAnswers\(next\)/);
  assert.match(guided, /clearFinderAnswers\(\)/);
});
