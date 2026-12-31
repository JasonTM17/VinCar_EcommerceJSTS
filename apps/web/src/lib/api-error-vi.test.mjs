import assert from "node:assert/strict";
import test from "node:test";

const { ApiError } = await import("./api.ts");
const { apiErrorMessageVi } = await import("./api-error-vi.ts");

/**
 * Extracts ASCII words (3+ letters) from a server message and asserts none of
 * them survive into the rendered Vietnamese copy — the core F-41 invariant:
 * raw English API strings must never reach the vi-VN UI.
 */
function assertNoServerWordsLeaked(output, serverMessage) {
  const words = String(serverMessage).match(/[A-Za-z]{3,}/g) ?? [];
  assert.ok(words.length > 0, "test setup: the server message must contain ASCII words");
  for (const word of words) {
    assert.ok(
      !output.toLowerCase().includes(word.toLowerCase()),
      `server word "${word}" from "${serverMessage}" leaked into: ${output}`,
    );
  }
  // The historical "API <status>: <message>" envelope must never surface either.
  assert.ok(!/\bAPI\s?\d{3}\b/.test(output), `API status envelope leaked into: ${output}`);
}

test("ApiError 401 'Invalid credentials' maps to Vietnamese with zero server words", () => {
  const err = new ApiError(401, "Unauthorized", { message: "Invalid credentials" });
  const output = apiErrorMessageVi(err);
  assert.equal(output, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.");
  assertNoServerWordsLeaked(output, "Invalid credentials");
});

test("every mapped status renders controlled Vietnamese copy only", () => {
  const expectations = new Map([
    [400, "Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại rồi thử lại."],
    [401, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại."],
    [403, "Tài khoản hiện tại không có quyền thực hiện thao tác này."],
    [404, "Không tìm thấy dữ liệu yêu cầu. Vui lòng tải lại trang rồi thử lại."],
    [409, "Thông tin vừa gửi đã tồn tại hoặc đã thay đổi. Vui lòng tải lại trang rồi thử lại."],
    [429, "Bạn vừa gửi nhiều yêu cầu. Vui lòng đợi một phút rồi thử lại."],
  ]);
  for (const [status, expected] of expectations) {
    const serverMessage = `Server error message for status ${status} with distinctive words xyzzy${status}`;
    const err = new ApiError(status, "Whatever", { message: serverMessage });
    const output = apiErrorMessageVi(err);
    assert.equal(output, expected, `status ${status} must map to its canonical copy`);
    assertNoServerWordsLeaked(output, serverMessage);
  }
});

test("the stable payment-unavailable code maps to actionable Vietnamese with zero server words", () => {
  const serverMessage = "Mock payments are disabled";
  const err = new ApiError(404, "Not Found", {
    statusCode: 404,
    error: "Not Found",
    code: "PAYMENT_NOT_AVAILABLE",
    message: serverMessage,
  });
  const output = apiErrorMessageVi(err);
  assert.equal(output, "Thanh toán mô phỏng chưa khả dụng trên môi trường này.");
  assertNoServerWordsLeaked(output, serverMessage);
});

test("loyalty and chat-lead machine codes map to controlled Vietnamese copy", () => {
  const cases = new Map([
    ["LOYALTY_INSUFFICIENT_POINTS", "Bạn không đủ điểm để đổi quà này."],
    ["LOYALTY_REWARD_INVALID", "Mã quà tặng không hợp lệ. Vui lòng chọn lại."],
    ["LOYALTY_USER_NOT_FOUND", "Không tìm thấy tài khoản. Vui lòng đăng nhập lại."],
    ["LEAD_NAME_INVALID", "Họ tên cần từ 2 đến 100 ký tự."],
    ["LEAD_PHONE_INVALID", "Số điện thoại cần từ 8 đến 15 chữ số, chỉ gồm số và ký tự + ( ) . -."],
    ["LEAD_EMAIL_INVALID", "Email không hợp lệ. Vui lòng kiểm tra lại."],
    ["LEAD_MESSAGE_INVALID", "Nội dung tư vấn tối đa 1000 ký tự."],
    ["LEAD_CONSENT_REQUIRED", "Bạn cần đồng ý để Lạc Việt EV liên hệ tư vấn."],
    ["LEAD_MODEL_INVALID", "Mẫu xe quan tâm không hợp lệ. Vui lòng chọn lại."],
    ["LEAD_SESSION_INVALID", "Phiên trò chuyện không hợp lệ. Vui lòng mở lại cửa sổ tư vấn."],
    ["LEAD_NOTE_INVALID", "Ghi chú tối đa 1000 ký tự."],
    ["CRM_COUPON_INVALID", "Mã giảm giá không hợp lệ, đã tắt, hết hạn hoặc hết lượt."],
    ["CART_LIMIT", "Giỏ hàng đã đủ 50 xe. Hãy xóa bớt trước khi thêm."],
    ["CART_TRIM_UNAVAILABLE", "Mẫu xe này hiện không bán hoặc chưa có giá niêm yết."],
    ["CART_ITEM_NOT_FOUND", "Không tìm thấy xe trong giỏ hàng."],
    ["CART_PREVIEW_INVALID", "Danh sách phiên bản xe không hợp lệ (tối đa 50)."],
    ["CART_USER_NOT_FOUND", "Không tìm thấy tài khoản. Vui lòng đăng nhập lại."],
  ]);
  for (const [code, expected] of cases) {
    const err = new ApiError(400, "Bad Request", { message: `${code}: raw server wording` });
    assert.equal(apiErrorMessageVi(err), expected, code);
  }
});

test("5xx statuses (500/502/503) all map to the server-error line", () => {
  const expected = "Máy chủ đang tạm thời gặp sự cố. Vui lòng thử lại sau ít phút.";
  for (const status of [500, 502, 503, 599]) {
    const err = new ApiError(status, "Internal Server Error", { message: "upstream database exploded" });
    const output = apiErrorMessageVi(err);
    assert.equal(output, expected, `status ${status}`);
    assertNoServerWordsLeaked(output, "upstream database exploded");
  }
});

test("unmapped statuses fall back to the generic Vietnamese line", () => {
  const expected = "Có lỗi xảy ra khi xử lý yêu cầu. Vui lòng thử lại sau.";
  for (const status of [402, 418, 422]) {
    const err = new ApiError(status, "Odd", { message: "some very specific english detail" });
    assert.equal(apiErrorMessageVi(err), expected, `status ${status}`);
  }
});

test("string[] server messages never leak either", () => {
  const err = new ApiError(400, "Bad Request", {
    message: ["email must be an email", "password must be longer than 8 characters"],
  });
  const output = apiErrorMessageVi(err);
  assertNoServerWordsLeaked(output, "email must be an email password must be longer than characters");
});

test("even a Vietnamese-looking server message is never passed through verbatim", () => {
  // The policy is keyed on status, not on the text: server copy stays a
  // server-side concern even if someone vi-ifies it later.
  const serverText = "Thông tin đăng nhập sai hoàn toàn khác";
  const err = new ApiError(401, "Unauthorized", { message: serverText });
  const output = apiErrorMessageVi(err);
  assert.notEqual(output, serverText);
  assert.equal(output, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.");
});

test("timeout errors map to the timeout line", () => {
  // Exact shape thrown by createApiFetch when the per-request timeout fires.
  const output = apiErrorMessageVi(new Error("API timeout after 15000ms"));
  assert.equal(output, "Yêu cầu mất quá nhiều thời gian. Vui lòng thử lại.");
});

test("network failures across browser engine wordings map to the network line", () => {
  const expected = "Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng rồi thử lại.";
  for (const wording of [
    "fetch failed", // Node/undici
    "Failed to fetch", // Chromium
    "NetworkError when attempting to fetch resource.", // Firefox
    "Load failed", // WebKit
  ]) {
    assert.equal(apiErrorMessageVi(new TypeError(wording)), expected, wording);
  }
});

test("a TypeError from client-side code is NOT mislabelled as a network error", () => {
  const err = new TypeError("Cannot read properties of undefined (reading 'id')");
  assert.equal(apiErrorMessageVi(err), "Có lỗi xảy ra khi xử lý yêu cầu. Vui lòng thử lại sau.");
});

test("unknown errors and non-Error values fall back to the generic Vietnamese line", () => {
  const expected = "Có lỗi xảy ra khi xử lý yêu cầu. Vui lòng thử lại sau.";
  const cases = [
    new Error("some random english boom"),
    "a bare string",
    null,
    undefined,
    42,
    {},
    { message: "plain object, not an Error" },
  ];
  for (const value of cases) {
    const output = apiErrorMessageVi(value);
    assert.equal(output, expected, `case: ${String(value)}`);
  }
});

test("generic fallback never echoes the unknown error's own message", () => {
  const output = apiErrorMessageVi(new Error("xyzzy distinctive english boom"));
  assert.ok(!output.includes("xyzzy"));
  assert.ok(!output.includes("boom"));
});

test("per-status overrides win for the overridden status only", () => {
  const custom401 = "Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại rồi thử lại.";
  const overrides = { 401: custom401 };
  assert.equal(apiErrorMessageVi(new ApiError(401, "Unauthorized", { message: "Invalid credentials" }), overrides), custom401);
  // Other statuses keep their canonical mapping.
  assert.equal(
    apiErrorMessageVi(new ApiError(403, "Forbidden", { message: "nope" }), overrides),
    "Tài khoản hiện tại không có quyền thực hiện thao tác này.",
  );
  // And the timeout/network/generic classes are unaffected by status overrides.
  assert.equal(apiErrorMessageVi(new Error("API timeout after 15000ms"), overrides), "Yêu cầu mất quá nhiều thời gian. Vui lòng thử lại.");
});

test("structurally ApiError-shaped objects are mapped even without instanceof", () => {
  // Guards the policy against duplicated module instances in a bundle: the
  // status is read structurally, so the English message is still dropped.
  const foreign = { name: "ApiError", status: 404, message: "API 404: Vehicle not found" };
  const output = apiErrorMessageVi(foreign);
  assert.equal(output, "Không tìm thấy dữ liệu yêu cầu. Vui lòng tải lại trang rồi thử lại.");
  assertNoServerWordsLeaked(output, "Vehicle not found");
});

test("a Nest '<CODE>: text' prefix resolves to code-specific Vietnamese copy", () => {
  // HttpException bodies carry the machine code as a prefix, with no `code`
  // field: the mapping still has to find it without echoing the wording.
  const serverMessage = "ONROAD_FEE_RULE_OVERLAP: the requested window overlaps another rule";
  const err = new ApiError(400, "Bad Request", { statusCode: 400, error: "Bad Request", message: serverMessage });
  assert.equal(
    apiErrorMessageVi(err),
    "Khoảng áp dụng trùng với một quy tắc phí khác cùng loại. Sửa khoảng ngày rồi thử lại.",
  );
  assertNoServerWordsLeaked(apiErrorMessageVi(err), serverMessage);
});

test("code-specific copy works for a conflict the generic 409 would hide", () => {
  const serverMessage = "CMS_VERSION_CONFLICT: page saved by another editor, reload before saving";
  const err = new ApiError(409, "Conflict", { statusCode: 409, message: serverMessage });
  assert.equal(
    apiErrorMessageVi(err),
    "Trang đã được người khác lưu ở phiên bản mới hơn. Tải lại trang trước khi lưu tiếp.",
  );
  assertNoServerWordsLeaked(apiErrorMessageVi(err), serverMessage);
});

test("an unknown machine code falls back to the status copy, never to the message", () => {
  const serverMessage = "SOMETHING_NEW_APPEARED: distinctive english words here";
  const err = new ApiError(400, "Bad Request", { message: serverMessage });
  assert.equal(apiErrorMessageVi(err), "Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại rồi thử lại.");
  assertNoServerWordsLeaked(apiErrorMessageVi(err), serverMessage);
});

test("a plain object with a numeric status but no ApiError name is NOT treated as an API error", () => {
  const output = apiErrorMessageVi({ status: 500, message: "weird object" });
  assert.equal(output, "Có lỗi xảy ra khi xử lý yêu cầu. Vui lòng thử lại sau.");
});
