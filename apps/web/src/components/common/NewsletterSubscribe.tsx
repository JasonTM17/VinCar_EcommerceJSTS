"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SubscribeState = "idle" | "submitting" | "success" | "error";

export function NewsletterSubscribe() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<SubscribeState>("idle");
  const [message, setMessage] = useState("");

  async function subscribe(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) {
      setState("error");
      setMessage("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    setState("submitting");
    setMessage("");
    try {
      await apiFetch<unknown>("/marketing/newsletter/subscribe", {
        method: "POST",
        body: JSON.stringify({ email: trimmed }),
      });
      setState("success");
      setMessage("Đăng ký thành công!");
      setEmail("");
    } catch (err) {
      setState("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div>
      <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-2">Bản tin ưu đãi</h4>
      <p className="text-xs text-slate-300 mb-3 max-w-md">
        Nhận tin khuyến mãi, mẫu xe mới và lịch lái thử sớm nhất.
      </p>
      <form onSubmit={subscribe} noValidate className="flex flex-col sm:flex-row gap-2 max-w-md">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Địa chỉ email của bạn"
          disabled={state === "submitting"}
          aria-label="Địa chỉ email"
          className="flex-1 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm text-white placeholder:text-slate-400 outline-none focus:border-[#00B4D8] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={state === "submitting"}
          className="rounded-lg bg-[#00B4D8] px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#071326] transition-colors hover:bg-[#3ac2e8] disabled:opacity-50"
        >
          {state === "submitting" ? "Đang gửi…" : "Đăng ký nhận tin"}
        </button>
      </form>
      {state === "success" && message && (
        <p role="status" className="mt-2 text-xs font-semibold text-emerald-300">{message}</p>
      )}
      {state === "error" && message && (
        <p role="alert" className="mt-2 text-xs font-semibold text-red-300">{message}</p>
      )}
    </div>
  );
}
