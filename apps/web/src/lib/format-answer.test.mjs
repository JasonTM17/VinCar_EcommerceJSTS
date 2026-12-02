import assert from "node:assert/strict";
import test from "node:test";

const { parseAnswerLines } = await import("./format-answer.ts");

test("renders bold markdown spans without keeping asterisks", () => {
  const lines = parseAnswerLines(
    "Pin xe điện được bảo hành **10 năm hoặc 200.000 km**, tổng đài **1900 26 02 88** [1].",
  );
  assert.deepEqual(lines, [
    {
      heading: false,
      segments: [
        { kind: "text", text: "Pin xe điện được bảo hành " },
        { kind: "bold", text: "10 năm hoặc 200.000 km" },
        { kind: "text", text: ", tổng đài " },
        { kind: "bold", text: "1900 26 02 88" },
        { kind: "text", text: " [1]." },
      ],
    },
  ]);
});

test("strips markdown heading hashes while preserving bold segments and line breaks", () => {
  const lines = parseAnswerLines("### **Nhận định**\n\n• Kiểm tra `RAG_CHAT_ENABLED`.\n• Đánh giá 5* và 2 * 3.");
  assert.deepEqual(lines, [
    { heading: true, segments: [{ kind: "bold", text: "Nhận định" }] },
    { heading: false, segments: [] },
    {
      heading: false,
      segments: [
        { kind: "text", text: "• Kiểm tra " },
        { kind: "code", text: "RAG_CHAT_ENABLED" },
        { kind: "text", text: "." },
      ],
    },
    { heading: false, segments: [{ kind: "text", text: "• Đánh giá 5* và 2 * 3." }] },
  ]);
});

test("keeps unmatched asterisks untouched as plain text", () => {
  const lines = parseAnswerLines("Ưu đãi **đặc biệt chưa đóng");
  assert.deepEqual(lines, [
    {
      heading: false,
      segments: [{ kind: "text", text: "Ưu đãi **đặc biệt chưa đóng" }],
    },
  ]);
});
