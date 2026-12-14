"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Minimal structural types for the Web Speech API — the standard TS DOM lib
 * does not ship SpeechRecognition yet, and we only need this narrow surface.
 */
export interface SpeechRecognitionResultItemLike {
  isFinal: boolean;
  0: { transcript: string };
}

export interface SpeechRecognitionResultListLike extends ArrayLike<SpeechRecognitionResultItemLike> {}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type SpeechWindow = {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
};

/**
 * Picks the SpeechRecognition constructor off a window-like object. Pure so
 * the Node test runner can drive it with fakes; the hook passes `window`.
 */
export function pickSpeechRecognition(win: SpeechWindow | undefined | null): SpeechRecognitionCtor | null {
  if (!win) return null;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/** Vietnamese user-facing copy for the recognition error codes we handle. */
export function speechErrorMessage(code: string | undefined): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Trình duyệt đã chặn quyền microphone — cho phép mic trong cài đặt trình duyệt, rồi mở lại trang này trực tiếp (tải lại trang) để được áp dụng.";
    case "audio-capture":
      return "Không tìm thấy microphone trên thiết bị này.";
    case "no-speech":
      return "Không nghe thấy giọng nói — bạn thử nói lại nhé.";
    case "network":
      return "Lỗi mạng khi nhận diện giọng nói. Hãy kiểm tra kết nối rồi thử lại.";
    case "language-not-supported":
      return "Trình duyệt này chưa hỗ trợ nhận diện tiếng Việt.";
    case "aborted":
      return "";
    default:
      return "Không nhận diện được giọng nói. Bạn có thể nhập tay như bình thường.";
  }
}

/** True when the given window can record speech at all. Pass `window` in the browser. */
export function isSpeechRecognitionSupported(win?: SpeechWindow): boolean {
  const target = win ?? (typeof window !== "undefined" ? (window as unknown as SpeechWindow) : undefined);
  return pickSpeechRecognition(target) !== null;
}

/**
 * Folds one recognition result event into the running transcript state.
 * Pure and exported so the Node test runner can cover multi-final sessions:
 * finals accumulate, interims are reported separately and never emitted.
 */
export function reduceRecognitionEvent(
  state: { final: string },
  event: SpeechRecognitionEventLike,
): { final: string; interim: string } {
  let final = state.final;
  let interim = "";
  for (let i = event.resultIndex; i < event.results.length; i += 1) {
    const result = event.results[i];
    const transcript = result?.[0]?.transcript ?? "";
    if (result?.isFinal) final += transcript;
    else interim += transcript;
  }
  return { final, interim };
}

export type VoiceInput = {
  supported: boolean;
  listening: boolean;
  error: string;
  start: () => void;
  stop: () => void;
};

/**
 * Records one utterance (vi-VN) with the Web Speech API. `onFinal` fires ONCE
 * per session (the first non-empty final result) and the recognition stops
 * itself right after, so a pausing speaker cannot trigger duplicate submits.
 * `onInterim` streams live text while speaking. Unsupported browsers report
 * `supported: false` and the caller hides the mic button.
 */
export function useVoiceInput(options: {
  onFinal: (transcript: string) => void;
  onInterim?: (transcript: string) => void;
}): VoiceInput {
  // SSR-safe: never read window during render, or hydration mismatches.
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  // Synchronous mirror of `listening` — a render-closure read cannot guard
  // two clicks inside the same tick (double start / Safari InvalidStateError).
  const listeningRef = useRef(false);
  const optionsRef = useRef(options);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    setSupported(isSpeechRecognitionSupported());
  }, []);

  const teardown = useCallback((mode: "stop" | "abort") => {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition[mode]();
      } catch {
        // already finished
      }
    }
    recognitionRef.current = null;
    listeningRef.current = false;
    setListening(false);
  }, []);

  const stop = useCallback(() => teardown("stop"), [teardown]);

  const start = useCallback(() => {
    if (typeof window === "undefined") return;
    if (listeningRef.current) return; // double-click guard
    const Ctor = pickSpeechRecognition(window as unknown as SpeechWindow);
    if (!Ctor) {
      setError("Trình duyệt này chưa hỗ trợ tìm xe bằng giọng nói — bạn nhập tay nhé.");
      return;
    }
    teardown("abort"); // a previous session may still be alive
    setError("");
    const recognition = new Ctor();
    recognition.lang = "vi-VN";
    recognition.continuous = false;
    recognition.interimResults = true;
    let final = "";
    let submitted = false;
    recognition.onresult = (event) => {
      // Accumulate only — Chrome emits several finals when the speaker pauses,
      // so the utterance is submitted ONCE on `onend`, never mid-sentence.
      const next = reduceRecognitionEvent({ final }, event);
      final = next.final;
      if (next.interim) optionsRef.current.onInterim?.((final + next.interim).trim());
    };
    recognition.onerror = (event) => {
      const message = speechErrorMessage(event.error);
      if (message) setError(message);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      listeningRef.current = false;
      setListening(false);
      const trimmed = final.trim();
      if (!submitted && trimmed) {
        submitted = true;
        optionsRef.current.onFinal(trimmed);
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      listeningRef.current = true;
      setListening(true);
    } catch {
      recognitionRef.current = null;
      listeningRef.current = false;
      setError("Không khởi động được tính năng thu âm. Bạn thử lại hoặc nhập tay nhé.");
    }
  }, [teardown]);

  // Hard-abort on unmount so the mic indicator never stays on.
  useEffect(() => () => teardown("abort"), [teardown]);

  return { supported, listening, error, start, stop };
}
