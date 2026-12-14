import assert from "node:assert/strict";
import test from "node:test";

import {
  pickSpeechRecognition,
  speechErrorMessage,
  isSpeechRecognitionSupported,
  reduceRecognitionEvent,
} from "./speech.ts";

test("pickSpeechRecognition returns null without a window", () => {
  assert.equal(pickSpeechRecognition(undefined), null);
  assert.equal(pickSpeechRecognition(null), null);
  assert.equal(pickSpeechRecognition({}), null);
});

test("prefers the standard SpeechRecognition over the webkit prefix", () => {
  class Standard {}
  class Webkit {}
  const ctor = pickSpeechRecognition({ SpeechRecognition: Standard, webkitSpeechRecognition: Webkit });
  assert.equal(ctor, Standard);
});

test("falls back to webkitSpeechRecognition (Safari)", () => {
  class Webkit {}
  assert.equal(pickSpeechRecognition({ webkitSpeechRecognition: Webkit }), Webkit);
});

test("isSpeechRecognitionSupported reflects the picked constructor", () => {
  class Standard {}
  assert.equal(isSpeechRecognitionSupported({ SpeechRecognition: Standard }), true);
  assert.equal(isSpeechRecognitionSupported({}), false);
});

test("speechErrorMessage maps every known code to its exact Vietnamese copy", () => {
  assert.equal(
    speechErrorMessage("not-allowed"),
    "Trình duyệt đã chặn quyền microphone — cho phép mic trong cài đặt trình duyệt, rồi mở lại trang này trực tiếp (tải lại trang) để được áp dụng.",
  );
  assert.equal(speechErrorMessage("service-not-allowed"), speechErrorMessage("not-allowed"));
  assert.equal(speechErrorMessage("audio-capture"), "Không tìm thấy microphone trên thiết bị này.");
  assert.equal(speechErrorMessage("no-speech"), "Không nghe thấy giọng nói — bạn thử nói lại nhé.");
  assert.equal(speechErrorMessage("network"), "Lỗi mạng khi nhận diện giọng nói. Hãy kiểm tra kết nối rồi thử lại.");
  assert.equal(speechErrorMessage("language-not-supported"), "Trình duyệt này chưa hỗ trợ nhận diện tiếng Việt.");
  assert.equal(speechErrorMessage("aborted"), "");
  assert.match(speechErrorMessage("something-else"), /nhập tay/);
  assert.match(speechErrorMessage(undefined), /nhập tay/);
});

function event(results, resultIndex = 0) {
  return { resultIndex, results };
}

test("reduceRecognitionEvent accumulates finals and reports interims separately", () => {
  // The browser's results list is cumulative; resultIndex marks the first NEW
  // result. Chrome emits several finals when the speaker pauses mid-sentence.
  let state = { final: "" };
  const first = reduceRecognitionEvent(state, event([{ isFinal: true, 0: { transcript: "Tôi cần xe " } }], 0));
  state = { final: first.final };
  const second = reduceRecognitionEvent(
    state,
    event(
      [
        { isFinal: true, 0: { transcript: "Tôi cần xe " } },
        { isFinal: true, 0: { transcript: "SUV 5 chỗ" } },
      ],
      1,
    ),
  );
  assert.equal(second.final, "Tôi cần xe SUV 5 chỗ");
  assert.equal(second.interim, "");
  const interim = reduceRecognitionEvent(
    state,
    event(
      [
        { isFinal: true, 0: { transcript: "Tôi cần xe " } },
        { isFinal: false, 0: { transcript: "đi làm…" } },
      ],
      1,
    ),
  );
  assert.equal(interim.final, state.final, "interim must never leak into the final transcript");
  assert.equal(interim.interim, "đi làm…");
});

test("reduceRecognitionEvent tolerates empty/missing transcripts", () => {
  const out = reduceRecognitionEvent({ final: "" }, event([{ isFinal: true, 0: { transcript: "" } }, { isFinal: false }], 0));
  assert.equal(out.final, "");
  assert.equal(out.interim, "");
});
