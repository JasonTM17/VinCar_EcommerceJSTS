"use client";

import { statusLabelVi } from "@/components/admin/antd/StatusTag";

type StatusTone = "emerald" | "amber" | "cyan" | "indigo" | "red" | "slate";

const TONE_COLORS: Record<StatusTone, string> = {
  emerald: "#34d399",
  amber: "#fbbf24",
  cyan: "#22d3ee",
  indigo: "#8c8fff",
  red: "#ffb4ab",
  slate: "#c0c7d4",
};

const STATUS_TONES: Record<string, StatusTone> = {
  // emerald — hoàn tất / tích cực
  RUNNING: "emerald",
  ACTIVE: "emerald",
  SUCCEEDED: "emerald",
  PAID: "emerald",
  PROCESSED: "emerald",
  CREDIT: "emerald",
  DELIVERED: "emerald",
  COMPLETED: "emerald",
  CONVERTED: "emerald",
  IN_STOCK: "emerald",
  SUBSCRIBED: "emerald",
  // amber — chờ cọc / chờ xử lý / giữ chỗ
  PENDING: "amber",
  PENDING_DEPOSIT: "amber",
  REQUESTED: "amber",
  CREATED: "amber",
  HELD: "amber",
  RESERVED: "amber",
  PREORDER: "amber",
  REFUND_PENDING: "amber",
  BOOKED: "amber",
  // cyan — đang giao / đang vận hành qua trạng thái trung gian
  APPROVED: "cyan",
  IN_TRANSIT: "cyan",
  CONFIRMED: "cyan",
  PUBLISHED: "cyan",
  // indigo — đã cọc / đã phân bổ / đã chốt tài sản
  DEPOSIT_PAID: "indigo",
  ALLOCATED: "indigo",
  SOLD: "indigo",
  REFUNDED: "indigo",
  // red — âm / lỗi
  CANCELLED: "red",
  NO_SHOW: "red",
  REJECTED: "red",
  FAILED: "red",
  EXPIRED: "red",
  DEBIT: "red",
  // slate — tạm dừng / ẩn / không hoạt động
  PAUSED: "slate",
  DISABLED: "slate",
  HIDDEN: "slate",
  DRAFT: "slate",
  RELEASED: "slate",
  UNSUBSCRIBED: "slate",
  ARCHIVED: "slate",
  INACTIVE: "slate",
};

function hexWithAlpha(hex: string, alphaHex: string) {
  return `${hex}${alphaHex}`;
}

export type StatusDotChipProps = {
  status: string | null | undefined;
  label?: string;
  className?: string;
};

/** Semantic Stitch status chip: 10% fill, 25% border and a 6px luminous dot. */
export function StatusDotChip({ status, label, className }: StatusDotChipProps) {
  const key = (status ?? "").trim().toUpperCase();
  const tone = STATUS_TONES[key] ?? "slate";
  const color = TONE_COLORS[tone];
  return (
    <span
      className={`admin-status-chip ${className ?? ""}`}
      style={{
        color,
        backgroundColor: hexWithAlpha(color, "1a"),
        borderColor: hexWithAlpha(color, "40"),
      }}
    >
      <span aria-hidden className="admin-status-chip__dot" style={{ backgroundColor: color }} />
      <span className="truncate">{label ?? statusLabelVi(key)}</span>
    </span>
  );
}
