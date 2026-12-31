"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { marketingEmailEnabled, priceAlertEmailEnabled } from "@/lib/lifecycle-ui";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

type PreferenceKey = "priceAlertEmail" | "marketingEmail";

export function EmailPreferences({ token }: { token: string }) {
  const [prefs, setPrefs] = useState({ priceAlertEmail: false, marketingEmail: false });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<PreferenceKey | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    setError("");
    apiFetch<unknown>("/me/notification-preferences", { token })
      .then((res) => {
        if (!live) return;
        setPrefs({
          priceAlertEmail: priceAlertEmailEnabled(res),
          marketingEmail: marketingEmailEnabled(res),
        });
      })
      .catch((err) => {
        if (!live) return;
        setFailed(true);
        setError(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, reloadKey]);

  async function toggle(key: PreferenceKey, next: boolean) {
    if (saving) return;
    setSaving(key);
    setMessage("");
    setError("");
    try {
      const saved = await apiFetch<unknown>("/me/notification-preferences", {
        method: "PUT",
        token,
        body: JSON.stringify({ [key]: next }),
      });
      if (saved === undefined) {
        setPrefs((current) => ({ ...current, [key]: next }));
      } else {
        setPrefs({
          priceAlertEmail: priceAlertEmailEnabled(saved),
          marketingEmail: marketingEmailEnabled(saved),
        });
      }
      if (key === "priceAlertEmail") {
        setMessage(next ? "Đã bật nhận email khi giá giảm." : "Đã tắt nhận email khi giá giảm.");
      } else {
        setMessage(next ? "Đã bật nhận email ưu đãi, khuyến mãi." : "Đã tắt nhận email ưu đãi, khuyến mãi.");
      }
    } catch (err) {
      setError(apiErrorMessageVi(err));
    } finally {
      setSaving(null);
    }
  }

  return (
    <section aria-label="Thiết lập email" className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-bold text-slate-900">Email nhận từ Lạc Việt EV</h2>
      {loading ? (
        <p role="status" className="mt-2 text-xs text-slate-500">
          Đang tải thiết lập email...
        </p>
      ) : failed ? (
        <div role="alert" className="mt-2 space-y-2 text-xs text-red-700">
          <p>Không tải được thiết lập email. {error}</p>
          <button
            type="button"
            className={`inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 font-semibold text-white ${FOCUS}`}
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Thử lại
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <label
            htmlFor="pref-price-alert-email"
            className={`flex min-h-11 items-start gap-3 text-sm font-semibold text-slate-900 ${
              saving ? "cursor-wait" : "cursor-pointer"
            }`}
          >
            <input
              id="pref-price-alert-email"
              type="checkbox"
              role="switch"
              aria-checked={prefs.priceAlertEmail}
              checked={prefs.priceAlertEmail}
              disabled={saving !== null}
              onChange={(event) => void toggle("priceAlertEmail", event.target.checked)}
              className={`mt-0.5 h-5 w-5 shrink-0 accent-[#0066CC] disabled:opacity-60 ${FOCUS}`}
            />
            <span>Nhận email khi giá phiên bản đang theo dõi giảm</span>
          </label>
          <label
            htmlFor="pref-marketing-email"
            className={`flex min-h-11 items-start gap-3 text-sm font-semibold text-slate-900 ${
              saving ? "cursor-wait" : "cursor-pointer"
            }`}
          >
            <input
              id="pref-marketing-email"
              type="checkbox"
              role="switch"
              aria-checked={prefs.marketingEmail}
              checked={prefs.marketingEmail}
              disabled={saving !== null}
              onChange={(event) => void toggle("marketingEmail", event.target.checked)}
              className={`mt-0.5 h-5 w-5 shrink-0 accent-[#0066CC] disabled:opacity-60 ${FOCUS}`}
            />
            <span>Nhận ưu đãi, khuyến mãi dịp đặc biệt</span>
          </label>
          <p className="text-xs text-slate-600">
            Có thể tắt bất kỳ lúc nào; email giao dịch về đơn hàng và lịch hẹn vẫn được gửi.
          </p>
          {error && (
            <p role="alert" className="text-xs font-semibold text-red-700">
              {error}
            </p>
          )}
          <p role="status" className="text-xs text-slate-700">
            {message}
          </p>
        </div>
      )}
    </section>
  );
}
