import assert from "node:assert/strict";
import test from "node:test";

const commerce = await import("./commerce.ts");

test("loan principal is an integer VND string after the prepaid percent", () => {
  assert.equal(commerce.loanPrincipalVnd("479000000", 20), "383200000");
  assert.equal(commerce.loanPrincipalVnd("479000000", 0), "479000000");
  assert.equal(commerce.loanPrincipalVnd("479000000", 100), "0");
  assert.equal(commerce.loanPrincipalVnd("479000000.5", 20), null);
  assert.equal(commerce.loanPrincipalVnd("479000000", 20.5), null);
});

test("schema price keeps the integer string and drops anything else", () => {
  assert.equal(commerce.schemaPrice("479000000"), "479000000");
  assert.equal(commerce.schemaPrice("0"), null);
  assert.equal(commerce.schemaPrice("479000000.5"), null);
  assert.equal(commerce.schemaPrice(null), null);
});

test("whole VND labels group the server digit string", () => {
  const label = commerce.formatWholeVnd("479000000");
  assert.match(label, /479/);
  assert.match(label, /₫/);
  assert.equal(commerce.formatWholeVnd("479000000.5"), "");
});

test("the purchase path names the commercial steps in order", () => {
  assert.deepEqual(
    commerce.PURCHASE_STEPS.map((step) => step.label),
    ["Chọn xe", "Trả góp", "Lăn bánh", "Lái thử", "Đặt cọc"],
  );
  assert.deepEqual(
    commerce.PURCHASE_STEPS.map((step) => step.href),
    ["/vehicles", "/finance", "/on-road", "/test-drive", "/configurator"],
  );
});
