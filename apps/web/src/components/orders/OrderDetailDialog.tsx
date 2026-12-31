"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { customerOrderDetailApiPath, type OrderDetail } from "@/lib/order-detail";
import { OrderDetailBody } from "@/components/orders/OrderDetailBody";
import { OrderAiPanel } from "@/components/orders/OrderAiPanel";

export interface OrderDetailDialogProps {
  orderId: string | null;
  token: string | null;
  onClose: () => void;
}

export function OrderDetailDialog({ orderId, token, onClose }: OrderDetailDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!orderId) return;
    if (!token) {
      setDetail(null);
      setLoading(false);
      setError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để xem chi tiết đơn hàng.");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setDetail(null);
    apiFetch<OrderDetail>(customerOrderDetailApiPath(orderId), { token })
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, token, reloadKey]);

  useEffect(() => {
    if (!orderId) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = panelRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusables || focusables.length === 0) {
        event.preventDefault();
        panelRef.current?.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (trigger && trigger.isConnected) trigger.focus();
    };
  }, [orderId]);

  if (!orderId) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-slate-50 p-5 shadow-2xl sm:rounded-3xl sm:p-7"
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="font-display text-xl font-bold text-slate-950">
            Chi tiết đơn hàng
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết đơn hàng"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {loading && (
          <div role="status" aria-busy="true" aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#0066CC]" />
            <p className="mt-2 text-xs text-slate-500">Đang tải chi tiết đơn hàng...</p>
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-white p-8 text-center">
            <p className="text-sm font-bold text-slate-900">{error}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {token && (
                <button
                  type="button"
                  onClick={() => setReloadKey((key) => key + 1)}
                  className="min-h-11 rounded-full bg-slate-950 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] cursor-pointer"
                >
                  Thử lại
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-full border border-slate-300 px-5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        )}

        {!loading && !error && detail && (
          <div className="space-y-4">
            <OrderDetailBody detail={detail} />
            <OrderAiPanel surface="customer" orderId={detail.id} token={token} />
          </div>
        )}
      </div>
    </div>
  );
}
