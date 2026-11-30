"use client";

import { Tag } from "antd";

/**
 * Shared admin status tag — ONE color mapping for every status in the admin
 * console so the same state always looks the same on any page.
 * antd Tag thay cho finance-ui/StatusBadge (Tailwind) cũ.
 *
 * green : running / positive    (RUNNING, ACTIVE, SUCCEEDED, PAID, PROCESSED, CREDIT…)
 * gold  : waiting / held         (PENDING, REQUESTED, CREATED, HELD, RESERVED…)
 * blue  : approved / completed    (APPROVED, DEPOSIT_PAID, COMPLETED, SOLD…)
 * default: paused / hidden        (PAUSED, DISABLED, HIDDEN, DRAFT, RELEASED…)
 * red   : negative / failed      (CANCELLED, REJECTED, FAILED, EXPIRED, DEBIT)
 */

const STATUS_TONES: Record<string, string> = {
  // green — running / positive
  RUNNING: "green",
  ACTIVE: "green",
  SUCCEEDED: "green",
  PAID: "green",
  PROCESSED: "green",
  CREDIT: "green",
  DELIVERED: "green",
  CONVERTED: "green",
  IN_STOCK: "green",
  SUBSCRIBED: "green",
  // gold — waiting / held
  PENDING: "gold",
  PENDING_DEPOSIT: "gold",
  REQUESTED: "gold",
  CREATED: "gold",
  HELD: "gold",
  RESERVED: "gold",
  PREORDER: "gold",
  // blue — approved / in progress / completed
  APPROVED: "blue",
  DEPOSIT_PAID: "blue",
  COMPLETED: "blue",
  IN_TRANSIT: "blue",
  ALLOCATED: "blue",
  SOLD: "blue",
  // default — paused / hidden / inactive
  PAUSED: "default",
  DISABLED: "default",
  HIDDEN: "default",
  DRAFT: "default",
  RELEASED: "default",
  UNSUBSCRIBED: "default",
  // red — negative / failed
  CANCELLED: "red",
  REJECTED: "red",
  FAILED: "red",
  EXPIRED: "red",
  DEBIT: "red",
};

export type StatusTagProps = {
  status: string | null | undefined;
  /** Optional display override; defaults to the raw status value. */
  label?: string;
  className?: string;
};

export function StatusTag({ status, label, className }: StatusTagProps) {
  const key = (status ?? "").trim().toUpperCase();
  const tone = STATUS_TONES[key] ?? "default";
  return (
    <Tag color={tone} className={className}>
      {(label ?? key) || "—"}
    </Tag>
  );
}
