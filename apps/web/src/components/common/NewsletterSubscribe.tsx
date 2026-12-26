"use client";

import { useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";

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
      // Attribute the signup to the campaign the visitor arrived with (stored
      // by the Header) so newsletter KPIs link back to the MarketingCampaign.
      const campaignCode = localStorage.getItem(STORAGE_KEYS.utmCampaign)?.trim();
      await apiFetch<unknown>("/marketing/newsletter/subscribe", {
        method: "POST",
        body: JSON.stringify({
          email: trimmed,
          ...(campaignCode ? { campaignCode } : {}),
        }),
      });
      setState("success");
      setMessage("Đăng ký thành công!");
      setEmail("");
    } catch (err) {
      setState("error");
      setMessage(apiErrorMessageVi(err));
    }
  }

  return (
    <div>
      <h2 className="text-sm font-semibold text-white tracking-wide mb-2">Bản tin Lạc Việt EV</h2>
      <p className="text-xs text-slate-400 mb-3 max-w-md">
        Nhận thông tin ưu đãi, lịch mở bán và sự kiện lái thử mới nhất.
      </p>
      <form onSubmit={subscribe} noValidate className="flex flex-col sm:flex-row gap-2 max-w-md">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Địa chỉ email của bạn"
          disabled={state === "submitting"}
          aria-label="Địa chỉ email"
          aria-invalid={state === "error" || undefined}
          className="flex-1 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 transition-colors focus:border-[#0066CC] disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={state === "submitting"}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0066CC] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0055B3] disabled:opacity-50 cursor-pointer"
        >
          {state === "submitting" ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Đang gửi…</span>
            </>
          ) : (
            "Đăng ký nhận tin"
          )}
        </button>
      </form>
      {state === "error" && message && (
        <p role="alert" className="mt-2 text-xs font-semibold text-red-400">
          {message}
        </p>
      )}
      {state === "success" && message && (
        <p role="status" className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{message}</span>
        </p>
      )}
    </div>
  );
}
