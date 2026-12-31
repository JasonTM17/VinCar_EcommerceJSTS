"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Printer } from "lucide-react";
import { copyTextToClipboard, printOrderDetail } from "@/components/orders/OrderDetailActions";

export interface OrderDetailToolbarProps {
  orderId: string;
  /** `dark` matches the admin drawer's dark glass surface. */
  variant?: "light" | "dark";
}

type CopyState = "idle" | "copied" | "failed";

/**
 * Print + copy controls shared by every order detail surface. Marked
 * `no-print` so the print stylesheet drops the buttons from the paper sheet.
 */
export function OrderDetailToolbar({ orderId, variant = "light" }: OrderDetailToolbarProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [announcement, setAnnouncement] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dark = variant === "dark";

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function scheduleReset() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setCopyState("idle");
    }, 2500);
  }

  async function handleCopy() {
    setAnnouncement("");
    const copied = await copyTextToClipboard(orderId);
    setCopyState(copied ? "copied" : "failed");
    setAnnouncement(
      copied
        ? "Đã sao chép mã đơn hàng."
        : "Không thể sao chép tự động. Vui lòng chọn mã đơn hàng và sao chép thủ công.",
    );
    scheduleReset();
  }

  function handlePrint() {
    const opened = printOrderDetail();
    setAnnouncement(opened ? "Đang mở hộp thoại in đơn hàng." : "Trình duyệt không hỗ trợ in trực tiếp.");
  }

  const buttonBase =
    "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50";
  const buttonTone = dark
    ? "border-white/10 bg-white/[0.04] text-[#c0c7d4] hover:border-[#3b9dff]/50 hover:text-[#a2c9ff] focus-visible:ring-[#3b9dff]"
    : "border-slate-200 bg-white text-slate-700 hover:border-[#0066CC] hover:text-[#0066CC] focus-visible:ring-[#0066CC]";
  const liveIcon = dark ? "text-[#34d399]" : "text-emerald-600";

  return (
    <div className="no-print flex flex-wrap items-center gap-2" data-no-print="true">
      <button type="button" onClick={handlePrint} className={`${buttonBase} ${buttonTone}`}>
        <Printer className="h-4 w-4" aria-hidden="true" />
        In đơn
      </button>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="Sao chép mã đơn"
        className={`${buttonBase} ${buttonTone}`}
      >
        {copyState === "copied" ? (
          <Check className={`h-4 w-4 ${liveIcon}`} aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
        Sao chép mã đơn
      </button>
      <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
