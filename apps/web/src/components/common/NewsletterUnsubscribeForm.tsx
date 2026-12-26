"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type UnsubscribeState = "idle" | "submitting" | "success" | "error";

export function NewsletterUnsubscribeForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<UnsubscribeState>("idle");
  const [message, setMessage] = useState("");

  async function unsubscribe(e: React.FormEvent) {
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
      await apiFetch<unknown>("/marketing/newsletter/unsubscribe", {
        method: "POST",
        body: JSON.stringify({ email: trimmed }),
      });
      setState("success");
      setMessage("Nếu địa chỉ này có trong danh sách, bạn đã được hủy nhận bản tin.");
      setEmail("");
    } catch (err) {
      setState("error");
      setMessage(apiErrorMessageVi(err));
    }
  }

  return (
    <div className="max-w-md">
      <form onSubmit={unsubscribe} noValidate className="flex flex-col sm:flex-row gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Địa chỉ email của bạn"
          disabled={state === "submitting"}
          aria-label="Địa chỉ email"
          aria-invalid={state === "error" || undefined}
          className="flex-1 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition-colors focus:border-[#0066CC] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={state === "submitting"}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0066CC] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0055B3] disabled:opacity-50 cursor-pointer"
        >
          {state === "submitting" ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Đang gửi…</span>
            </>
          ) : (
            "Hủy nhận bản tin"
          )}
        </button>
      </form>
      {state === "error" && message && (
        <p role="alert" className="mt-2 text-xs font-semibold text-red-600">
          {message}
        </p>
      )}
      {state === "success" && message && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}
