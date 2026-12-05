import assert from "node:assert/strict";
import test from "node:test";

const {
  TEST_DRIVE_DELIVERY_MODES,
  DELIVERY_MODE_LABEL,
  HOME_FIELD_CAPS,
  AT_HOME_ARRANGEMENT_NOTE,
  validateHomeAddressVi,
  formatHomeAddress,
} = await import("./test-drive-home.ts");

const validFields = {
  homeAddress: "Số 12 ngõ 34 đường Láng",
  homeWard: "Phường Láng Thượng",
  homeDistrict: "Quận Đống Đa",
  homeCity: "Hà Nội",
};

test("delivery modes mirror the API enum and every mode has a vi-VN label", () => {
  assert.deepEqual([...TEST_DRIVE_DELIVERY_MODES], ["AT_DEALER", "AT_HOME"]);
  for (const mode of TEST_DRIVE_DELIVERY_MODES) {
    assert.equal(typeof DELIVERY_MODE_LABEL[mode], "string");
    assert.ok(DELIVERY_MODE_LABEL[mode].length > 0);
    // Labels are Vietnamese words, never the raw enum code.
    assert.equal(DELIVERY_MODE_LABEL[mode].includes("_"), false);
  }
});

test("caps mirror the server DTO caps", () => {
  assert.deepEqual(HOME_FIELD_CAPS, { homeAddress: 200, homeWard: 80, homeDistrict: 80, homeCity: 80 });
});

test("a complete address passes validation", () => {
  assert.equal(validateHomeAddressVi(validFields), null);
});

test("each missing or whitespace-only part fails with a vi-VN required message", () => {
  for (const key of ["homeAddress", "homeWard", "homeDistrict", "homeCity"]) {
    for (const empty of ["", "   "]) {
      const message = validateHomeAddressVi({ ...validFields, [key]: empty });
      assert.ok(message, `${key} should be required`);
      assert.match(message, /^Vui lòng nhập /);
    }
  }
});

test("the street address is reported before the ward when both are missing", () => {
  const message = validateHomeAddressVi({ homeAddress: "", homeWard: "", homeDistrict: "", homeCity: "" });
  assert.match(message, /địa chỉ nhận xe/);
});

test("each over-cap part fails even though every part is present", () => {
  for (const [key, cap] of Object.entries(HOME_FIELD_CAPS)) {
    const message = validateHomeAddressVi({ ...validFields, [key]: "x".repeat(cap + 1) });
    assert.ok(message, `${key} over cap should fail`);
    assert.match(message, /tối đa/);
  }
  for (const [key, cap] of Object.entries(HOME_FIELD_CAPS)) {
    assert.equal(validateHomeAddressVi({ ...validFields, [key]: "x".repeat(cap) }), null, `${key} at cap should pass`);
  }
});

test("surrounding whitespace does not count toward the cap", () => {
  const padded = `  ${"x".repeat(HOME_FIELD_CAPS.homeCity)}  `;
  assert.equal(validateHomeAddressVi({ ...validFields, homeCity: padded }), null);
});

test("formatHomeAddress joins the parts in Vietnamese administrative order", () => {
  assert.equal(
    formatHomeAddress(validFields),
    "Số 12 ngõ 34 đường Láng, Phường Láng Thượng, Quận Đống Đa, Hà Nội",
  );
});

test("formatHomeAddress skips missing and blank parts defensively", () => {
  assert.equal(formatHomeAddress({ homeAddress: "Số 1", homeCity: "Hà Nội" }), "Số 1, Hà Nội");
  assert.equal(formatHomeAddress({}), "");
  assert.equal(formatHomeAddress({ homeAddress: "   " }), "");
});

test("the arrangement note confirms through staff and never promises coverage or pricing", () => {
  assert.match(AT_HOME_ARRANGEMENT_NOTE, /liên hệ xác nhận/);
  assert.doesNotMatch(AT_HOME_ARRANGEMENT_NOTE, /miễn phí|phí|đồng|km/i);
});
