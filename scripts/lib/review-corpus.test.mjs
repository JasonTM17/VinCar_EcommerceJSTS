import assert from "node:assert/strict";
import { test } from "node:test";
import { generateReview, personaFor, ratingFor } from "./review-corpus.mjs";

const model = { name: "LV-5 SUV", slug: "lv-5-suv", category: "SUV", seats: 5, segment: "gia-dinh" };
const trim = { id: "trim-1", name: "Plus", rangeKm: 420 };

test("ratingFor is deterministic and always in 1..5", () => {
  const seen = new Set();
  for (let index = 1; index <= 120; index += 1) {
    const email = `demo.customer${String(index).padStart(3, "0")}@autonova.local`;
    const first = ratingFor(email, "lv-5-suv");
    assert.equal(first, ratingFor(email, "lv-5-suv"));
    assert.ok(first >= 1 && first <= 5);
    seen.add(first);
  }
  assert.ok(seen.size >= 4, `expected a spread of ratings, got ${[...seen].join(",")}`);
});

test("personaFor matches the vehicle segment", () => {
  assert.ok(["business", "budget", "firstEv"].includes(personaFor("a@b.c", { slug: "lv-cargo-v9", category: "Van", segment: "doanh-nghiep" })));
  assert.ok(["enthusiast", "tech", "commuter"].includes(personaFor("a@b.c", { slug: "lv-sport-gt", category: "Coupe", segment: "hieu-nang" })));
  assert.ok(["city", "budget", "firstEv", "commuter"].includes(personaFor("a@b.c", { slug: "lv-mini-m4", category: "Mini", segment: "do-thi" })));
  assert.ok(["family", "business", "firstEv"].includes(personaFor("a@b.c", { slug: "lv-7-mpv", category: "MPV", seats: 7, segment: "gia-dinh" })));
});

test("generateReview is deterministic for one customer/model/rating", () => {
  const email = "demo.customer007@autonova.local";
  const first = generateReview({ email, model, trim, rating: 5 });
  const second = generateReview({ email, model, trim, rating: 5 });
  assert.deepEqual(first, second);
  assert.equal(first.rating, 5);
});

test("generated reviews respect the API limits and name the model", () => {
  for (const rating of [1, 2, 3, 4, 5]) {
    for (let index = 1; index <= 20; index += 1) {
      const review = generateReview({
        email: `demo.customer${String(index).padStart(3, "0")}@autonova.local`,
        model,
        trim,
        rating,
      });
      assert.ok(review.title.length >= 1 && review.title.length <= 120, `title ${review.title.length}`);
      assert.ok(review.body.length >= 300 && review.body.length <= 2000, `body ${review.body.length}`);
      assert.match(review.body, /LV-5 SUV/);
      assert.ok(!review.body.includes("undefined"), "no unfilled template slot");
    }
  }
});

test("low ratings criticize service/price while high ratings praise them", () => {
  const email = "demo.customer010@autonova.local";
  const five = generateReview({ email, model, trim, rating: 5 }).body;
  const one = generateReview({ email, model, trim, rating: 1 }).body;
  assert.match(five, /(hài lòng|đáng tiền|xứng đáng|giới thiệu|nói có)/i);
  assert.match(one, /(không hài lòng|thất vọng|cân nhắc)/i);
  assert.ok(!five.includes("Tôi không hài lòng"));
});

test("the corpus spans the aspects the psychology digest extracts", () => {
  const bodies = [];
  for (let index = 1; index <= 40; index += 1) {
    const email = `demo.customer${String(index).padStart(3, "0")}@autonova.local`;
    bodies.push(generateReview({ email, model, trim, rating: (index % 5) + 1 }).body);
  }
  const text = bodies.join(" ");
  for (const cue of ["giá", "pin", "gia đình", "đại lý", "bảo hành", "an toàn"]) {
    assert.ok(text.includes(cue), `missing aspect cue: ${cue}`);
  }
  assert.match(text, /(thiết kế|nội thất|màn hình|ngoại thất|công nghệ)/);
});
