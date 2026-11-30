"use client";

/**
 * Shared admin status badge — ONE color mapping for every status in the admin
 * console so the same state always looks the same on any page.
 *
 * emerald : running / positive    (RUNNING, ACTIVE, SUCCEEDED, PAID, PROCESSED, CREDIT…)
 * amber   : waiting / held        (PENDING, REQUESTED, CREATED, HELD, RESERVED…)
 * sky     : approved / completed  (APPROVED, DEPOSIT_PAID, COMPLETED, SOLD…)
 * slate   : paused / hidden       (PAUSED, DISABLED, HIDDEN, DRAFT, RELEASED…)
 * red     : negative / failed     (CANCELLED, REJECTED, FAILED, EXPIRED, DEBIT)
 */

const STATUS_TONES: Record<string, string> = {
  // emerald — running / positive
  RUNNING: "bg-emerald-100 text-emerald-800",
  ACTIVE: "bg-emerald-100 text-emerald-800",
  SUCCEEDED: "bg-emerald-100 text-emerald-800",
  PAID: "bg-emerald-100 text-emerald-800",
  PROCESSED: "bg-emerald-100 text-emerald-800",
  CREDIT: "bg-emerald-100 text-emerald-800",
  DELIVERED: "bg-emerald-100 text-emerald-800",
  CONVERTED: "bg-emerald-100 text-emerald-800",
  IN_STOCK: "bg-emerald-100 text-emerald-800",
  SUBSCRIBED: "bg-emerald-100 text-emerald-800",
  // amber — waiting / held
  PENDING: "bg-amber-100 text-amber-800",
  PENDING_DEPOSIT: "bg-amber-100 text-amber-800",
  REQUESTED: "bg-amber-100 text-amber-800",
  CREATED: "bg-amber-100 text-amber-800",
  HELD: "bg-amber-100 text-amber-800",
  RESERVED: "bg-amber-100 text-amber-800",
  PREORDER: "bg-amber-100 text-amber-800",
  // sky — approved / in progress / completed
  APPROVED: "bg-sky-100 text-sky-800",
  DEPOSIT_PAID: "bg-sky-100 text-sky-800",
  COMPLETED: "bg-sky-100 text-sky-800",
  IN_TRANSIT: "bg-sky-100 text-sky-800",
  ALLOCATED: "bg-sky-100 text-sky-800",
  SOLD: "bg-sky-100 text-sky-800",
  // slate — paused / hidden / inactive
  PAUSED: "bg-slate-100 text-slate-600",
  DISABLED: "bg-slate-100 text-slate-600",
  HIDDEN: "bg-slate-100 text-slate-600",
  DRAFT: "bg-slate-100 text-slate-600",
  RELEASED: "bg-slate-100 text-slate-600",
  UNSUBSCRIBED: "bg-slate-100 text-slate-600",
  // red — negative / failed
  CANCELLED: "bg-red-100 text-red-700",
  REJECTED: "bg-red-100 text-red-700",
  FAILED: "bg-red-100 text-red-700",
  EXPIRED: "bg-red-100 text-red-700",
  DEBIT: "bg-red-100 text-red-700",
};

export type StatusBadgeProps = {
  status: string | null | undefined;
  /** Optional display override; defaults to the raw status value. */
  label?: string;
  className?: string;
};

export function StatusBadge({ status, label, className = "" }: StatusBadgeProps) {
  const key = (status ?? "").trim().toUpperCase();
  const tone = STATUS_TONES[key] ?? "bg-slate-100 text-slate-600";
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-full px-2 py-1 text-xs font-bold ${tone}${className ? ` ${className}` : ""}`}
    >
      {(label ?? key) || "—"}
    </span>
  );
}
