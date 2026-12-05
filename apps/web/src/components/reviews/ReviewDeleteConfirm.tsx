"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";

interface ReviewDeleteConfirmProps {
  busy: boolean;
  /** Server-mapped Vietnamese error from the last failed attempt, if any. */
  errorText?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Vietnamese confirm dialog for the owner review delete edge, shared by the
 * /me reviews tab and the vehicle-page reviews section so the destructive
 * action reads and behaves identically on both surfaces. Stays open on
 * failure — with the error rendered inside — so retry is one click away.
 */
export function ReviewDeleteConfirm({ busy, errorText, onCancel, onConfirm }: ReviewDeleteConfirmProps) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [busy, onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="review-delete-title"
        className="w-full max-w-md space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <h3 id="review-delete-title" className="text-base font-extrabold text-slate-900">
          Xóa đánh giá này?
        </h3>
        <p className="text-xs leading-relaxed text-slate-600">
          Đánh giá sẽ bị xóa vĩnh viễn khỏi trang xe. Thao tác không thể hoàn tác.
        </p>
        {errorText ? (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
            {errorText}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={onCancel}
            className="cursor-pointer rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Quay lại
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            {busy ? "Đang xóa..." : "Xóa đánh giá"}
          </button>
        </div>
      </div>
    </div>
  );
}
