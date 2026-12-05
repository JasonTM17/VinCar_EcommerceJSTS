import assert from "node:assert/strict";
import test from "node:test";

const { buildConfiguratorQuery, parseConfiguratorLink } = await import("./configurator-share.ts");

test("a full rental configuration round-trips through the query string", () => {
  const state = {
    model: "lv-5-suv",
    trimId: "cmk1trim00000000000000001",
    colorId: "cmk1color0000000000000001",
    optionIds: ["cmk1opt10000000000000001", "cmk1opt20000000000000002"],
    batteryMode: "RENTAL",
    rentalPlanKey: "THUEPIN-MO-RONG",
  };
  const query = buildConfiguratorQuery(state);
  const params = new URLSearchParams(query);
  // The encoding stays plain and readable — no base64 blobs, no prices.
  assert.equal(params.get("model"), "lv-5-suv");
  assert.equal(params.get("trim"), state.trimId);
  assert.equal(params.get("color"), state.colorId);
  assert.equal(params.get("options"), state.optionIds.join(","));
  assert.equal(params.get("battery"), "rent");
  assert.equal(params.get("plan"), "THUEPIN-MO-RONG");
  assert.equal(params.has("trimId"), false, "legacy param is never written");
  assert.doesNotMatch(query, /000000000\s?₫/);
  assert.doesNotMatch(query, /price/i);

  const parsed = parseConfiguratorLink(Object.fromEntries(params.entries()));
  assert.equal(parsed.model, state.model);
  assert.equal(parsed.trimId, state.trimId);
  assert.equal(parsed.colorId, state.colorId);
  assert.deepEqual(parsed.optionIds, [...state.optionIds]);
  assert.equal(parsed.batteryRental, true);
  assert.equal(parsed.planKey, "THUEPIN-MO-RONG");
});

test("a purchase configuration omits the battery and plan params entirely", () => {
  const query = buildConfiguratorQuery({
    model: "lv-sport-gt",
    trimId: "trim1",
    colorId: "color1",
    optionIds: [],
    batteryMode: "PURCHASE",
    rentalPlanKey: "THUEPIN-CAO-CAP",
  });
  const params = new URLSearchParams(query);
  assert.equal(params.has("battery"), false);
  assert.equal(params.has("plan"), false);
  assert.equal(params.has("options"), false, "empty option list is not encoded");
});

test("the legacy trimId param is still read but loses to the canonical trim param", () => {
  const legacyOnly = parseConfiguratorLink({ trimId: "legacytrim1" });
  assert.equal(legacyOnly.trimId, "legacytrim1");
  const both = parseConfiguratorLink({ trimId: "legacytrim1", trim: "canonicaltrim1" });
  assert.equal(both.trimId, "canonicaltrim1");
  // A malformed canonical param must not shadow a valid legacy one... it is
  // simply dropped and the legacy value applies.
  const malformedCanonical = parseConfiguratorLink({ trim: "bad trim!!", trimId: "legacytrim1" });
  assert.equal(malformedCanonical.trimId, "legacytrim1");
});

test("malformed, hostile or truncated input is silently dropped, never thrown", () => {
  const garbage = parseConfiguratorLink({
    model: "UPPER CASE!!",
    trim: "has space",
    color: "<script>",
    options: "good-id-1,bad id,,<script>,good-id-1,also_good-2",
    battery: "RENTAL",
    plan: "plan with spaces",
  });
  assert.equal(garbage.model, null);
  assert.equal(garbage.trimId, null);
  assert.equal(garbage.colorId, null);
  assert.deepEqual(garbage.optionIds, ["good-id-1", "also_good-2"], "valid entries survive, duplicates collapse");
  // battery is case-insensitive on read but only the exact rent token activates.
  assert.equal(garbage.batteryRental, false);
  assert.equal(garbage.planKey, null);
  assert.equal(parseConfiguratorLink({ battery: "rent" }).batteryRental, true);
  assert.equal(parseConfiguratorLink({ battery: "buy" }).batteryRental, false);

  // Null, undefined and non-string values can never crash the parser.
  assert.deepEqual(parseConfiguratorLink(null), {
    model: null,
    trimId: null,
    colorId: null,
    optionIds: [],
    batteryRental: false,
    planKey: null,
  });
  assert.equal(parseConfiguratorLink(undefined).model, null);
  assert.equal(parseConfiguratorLink({}).model, null);
  assert.equal(parseConfiguratorLink({ model: "lv-5-suv" }).model, "lv-5-suv");
});

test("the encoder drops malformed identifiers instead of writing a broken link", () => {
  const query = buildConfiguratorQuery({
    model: "Not A Slug",
    trimId: "trim with spaces",
    colorId: "",
    optionIds: ["valid-opt", "has space", "valid-opt"],
    batteryMode: "RENTAL",
    rentalPlanKey: "plan!!",
  });
  const params = new URLSearchParams(query);
  assert.equal(params.has("model"), false);
  assert.equal(params.has("trim"), false);
  assert.equal(params.has("color"), false);
  assert.equal(params.get("options"), "valid-opt", "deduplicated and filtered");
  assert.equal(params.get("battery"), "rent");
  assert.equal(params.has("plan"), false);
});

test("share params never carry prices or personal data by construction", () => {
  const query = buildConfiguratorQuery({
    model: "lv-mini-m4",
    trimId: "t1",
    colorId: "c1",
    optionIds: ["o1"],
    batteryMode: "RENTAL",
    rentalPlanKey: "THUEPIN-TIEU-CHUAN",
  });
  // Only the six documented keys may ever appear.
  const keys = [...new URLSearchParams(query).keys()].sort();
  assert.deepEqual(keys, ["battery", "color", "model", "options", "plan", "trim"]);
});
