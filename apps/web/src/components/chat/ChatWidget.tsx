"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, MessageCircle, PhoneCall, Send, Trash2, X } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import { ChatLeadForm } from "./ChatLeadForm";
import { ChatMessageList } from "./ChatMessageList";
import { ZaloEscalationRow, ZaloFab } from "./ZaloButton";
import type { ChatHistoryResponse, ChatMessageResponse, ChatMessageView } from "./chat-types";
import { normalizeHistoryVehicles } from "./chat-types";
import { chatSuggestions, vehicleSlugFromPath } from "@/lib/chat-ui";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const SESSION_KEY = STORAGE_KEYS.chatSessionId;

const WELCOME: ChatMessageView = {
  id: "welcome",
  role: "ASSISTANT",
  content: "Xin chào! Anh/chị cần tư vấn mẫu xe Lạc Việt EV, giá lăn bánh, tầm di chuyển hay lịch lái thử?",
};

export function ChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessageView[]>([WELCOME]);
  const [suggestions, setSuggestions] = useState<readonly string[]>(() => chatSuggestions(pathname));
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [leadFormOpen, setLeadFormOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const loadedSessionRef = useRef<string | null>(null);
  const historyAbortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    setSessionId(window.localStorage.getItem(SESSION_KEY));
    const syncAuthSession = () => {
      const nextSession = window.localStorage.getItem(SESSION_KEY);
      historyAbortRef.current?.abort();
      loadedSessionRef.current = null;
      setSessionId(nextSession);
      if (!nextSession) {
        setMessages([WELCOME]);
        setError("");
        setConfirmDelete(false);
      }
    };
    window.addEventListener("lacviet-auth-changed", syncAuthSession);
    return () => window.removeEventListener("lacviet-auth-changed", syncAuthSession);
  }, []);

  useEffect(() => {
    setSuggestions(chatSuggestions(pathname));
  }, [pathname]);

  useEffect(() => {
    if (!open || !sessionId || loadedSessionRef.current === sessionId) return;
    loadedSessionRef.current = sessionId;
    const token = window.localStorage.getItem(STORAGE_KEYS.token);
    const controller = new AbortController();
    historyAbortRef.current = controller;
    apiFetch<ChatHistoryResponse>(`/chat/sessions/${sessionId}/messages`, { token, signal: controller.signal })
      .then((history) => {
        if (controller.signal.aborted || history.messages.length === 0) return;
        setMessages(
          history.messages.map((message) => ({
            id: message.id,
            role: message.role,
            content: message.content,
            createdAt: message.createdAt,
            actions: message.metadata?.actions,
            citations: message.metadata?.citations,
            vehicles: normalizeHistoryVehicles(message.metadata?.vehicles),
          })),
        );
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        // A transient read failure (offline, 5xx) must not discard a usable
        // conversation: keep the stored id and retry the load on the next open.
        loadedSessionRef.current = null;
        setError("Không tải được lịch sử trò chuyện. Vui lòng thử lại.");
      });
    return () => controller.abort();
  }, [open, sessionId]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        fabRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Escape returns to the chat first; the draft stays mounted and hidden.
      if (leadFormOpen) {
        setLeadFormOpen(false);
        return;
      }
      setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, leadFormOpen]);

  useEffect(() => {
    if (open && !leadFormOpen) inputRef.current?.focus();
  }, [open, leadFormOpen]);

  useEffect(() => {
    if (!open || leadFormOpen) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [messages, loading, open, leadFormOpen]);

  const resetConversation = useCallback(() => {
    historyAbortRef.current?.abort();
    window.localStorage.removeItem(SESSION_KEY);
    loadedSessionRef.current = null;
    setSessionId(null);
    setMessages([WELCOME]);
    setSuggestions(chatSuggestions(pathname));
    setError("");
  }, [pathname]);

  async function sendMessage(rawText: string) {
    const text = rawText.trim();
    // The ref closes the double-click window that state updates leave open.
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    // A pending history load must not overwrite the messages of this send.
    historyAbortRef.current?.abort();
    setError("");
    setInput("");
    setLoading(true);
    const userMessage: ChatMessageView = {
      id: `local-user-${Date.now()}`,
      role: "USER",
      content: text,
    };
    setMessages((current) => [...current, userMessage]);

    try {
      const token = window.localStorage.getItem(STORAGE_KEYS.token);
      const response = await apiFetch<ChatMessageResponse>("/chat/messages", {
        method: "POST",
        token,
        // LLM generation (up to 12s) plus cold start needs more headroom than
        // the default 15s storefront read timeout.
        timeoutMs: 30_000,
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : {}),
          message: text,
          pageContext: pathname,
        }),
      });
      window.localStorage.setItem(SESSION_KEY, response.sessionId);
      loadedSessionRef.current = response.sessionId;
      setSessionId(response.sessionId);
      setSuggestions(response.suggestions);
      setMessages((current) => [
        ...current,
        {
          id: response.message.id,
          role: "ASSISTANT",
          content: response.message.content,
          createdAt: response.message.createdAt,
          actions: response.actions,
          vehicles: response.vehicles,
          citations: response.citations,
        },
      ]);
    } catch (err) {
      // The server never stored this message: drop the optimistic bubble and
      // put the text back into the input so nothing is silently lost.
      setMessages((current) => current.filter((message) => message.id !== userMessage.id));
      setInput(text);
      if (err instanceof ApiError && err.status === 429) {
        setError("Bạn gửi hơi nhanh, vui lòng đợi một lát rồi thử lại.");
      } else {
        setError("Không gửi được tin nhắn. Vui lòng thử lại.");
      }
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  }

  async function deleteConversation() {
    if (!sessionId) {
      resetConversation();
      setConfirmDelete(false);
      return;
    }
    try {
      const token = window.localStorage.getItem(STORAGE_KEYS.token);
      await apiFetch(`/chat/sessions/${sessionId}`, { method: "DELETE", token });
      resetConversation();
      setConfirmDelete(false);
    } catch {
      setError("Không xóa được cuộc trò chuyện.");
    }
  }

  return (
    <>
      {/* Stay mounted while closed so chat and lead-form state survive toggling/close. */}
      <section
        aria-label="Tư vấn xe Lạc Việt EV"
        className={`fixed bottom-24 right-4 z-[70] h-[min(580px,calc(100dvh-11.5rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-[#FAFAFA] shadow-2xl ${
          open ? "flex" : "hidden"
        }`}
      >
          <header className="flex items-center gap-3 bg-[#0B0B0C] px-4 py-3 text-[#F5F3EE]">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0066CC]">
              <Bot className="w-5 h-5 text-white" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">Tư vấn xe Lạc Việt EV</h2>
              <p className="text-[11px] text-[#C9C5BD]">
                {vehicleSlugFromPath(pathname) ? "Đang xem trang xe này" : "Trả lời theo dữ liệu đang mở bán"}
              </p>
            </div>
            {confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void deleteConversation()}
                  className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                >
                  Xóa
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg bg-white/10 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/20 cursor-pointer"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => (sessionId ? setConfirmDelete(true) : resetConversation())}
                aria-label="Xóa cuộc trò chuyện"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng tư vấn"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div className={leadFormOpen ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
            <div
              role="log"
              aria-label="Hội thoại tư vấn"
              className="custom-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
            >
                <ChatMessageList messages={messages} />
                {loading && (
                  <div className="flex justify-start" aria-live="polite">
                    <div className="rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 shadow-sm">
                      Đang trả lời<span className="animate-pulse">…</span>
                    </div>
                  </div>
                )}
                <div ref={bottomRef} />
              </div>

              {error && (
                <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700">
                  {error}
                </p>
              )}

              <div className="border-t border-slate-200 bg-white px-3 py-2">
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {suggestions.map((suggestion, index) => (
                    <button
                      key={`${index}-${suggestion}`}
                      type="button"
                      onClick={() => void sendMessage(suggestion)}
                      disabled={loading}
                      className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#0066CC] hover:border-[#0066CC] disabled:opacity-50 cursor-pointer"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <form
                  className="flex items-center gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void sendMessage(input);
                  }}
                >
                  <label htmlFor="chat-message-input" className="sr-only">
                    Nội dung tin nhắn
                  </label>
                  <input
                    id="chat-message-input"
                    ref={inputRef}
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    maxLength={800}
                    placeholder="Nhập câu hỏi…"
                    className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition-colors focus:border-[#0066CC]"
                  />
                  <button
                    type="submit"
                    disabled={loading || input.trim().length === 0}
                    aria-label="Gửi tin nhắn"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0066CC] text-white transition-colors hover:bg-[#0055B3] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
          </div>

          <div
            id="chat-lead-panel"
            className={
              leadFormOpen
                ? "custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-[#FAFAFA] px-4 py-4"
                : "hidden"
            }
          >
            <ChatLeadForm active={open && leadFormOpen} modelSlug={vehicleSlugFromPath(pathname)} sessionId={sessionId} />
          </div>

          <div className="border-t border-slate-200 bg-white px-3 py-1.5">
            <button
              type="button"
              onClick={() => setLeadFormOpen((value) => !value)}
              aria-expanded={leadFormOpen}
              aria-controls={leadFormOpen ? "chat-lead-panel" : undefined}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold text-[#0066CC] hover:bg-slate-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
            >
              <PhoneCall aria-hidden="true" className="h-4 w-4" />
              {leadFormOpen ? "Quay lại trò chuyện" : "Để lại thông tin tư vấn"}
            </button>
          </div>

          <ZaloEscalationRow />
      </section>

      {/* Hidden while the panel is open: the panel would overlap this spot and
          the escalation row inside it already offers the same handoff. */}
      {!open && <ZaloFab />}

      <button
        ref={fabRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? "Đóng tư vấn xe" : "Mở tư vấn xe"}
        className="fixed bottom-5 right-5 z-[70] flex h-14 w-14 items-center justify-center rounded-full bg-slate-950 text-white shadow-2xl transition-transform hover:scale-105 hover:bg-[#0066CC] motion-reduce:transform-none cursor-pointer"
      >
        {open ? <X className="w-6 h-6" /> : <MessageCircle className="w-6 h-6" />}
      </button>
    </>
  );
}
