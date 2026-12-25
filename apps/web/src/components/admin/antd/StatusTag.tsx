"use client";

import { Tag } from "antd";

/**
 * Shared admin status tag — ONE color mapping for every status in the admin
 * console so the same state always looks the same on any page.
 *
 * green : đang chạy / tích cực       (RUNNING, ACTIVE, SUCCEEDED, PAID, PROCESSED, CREDIT…)
 * gold  : đang chờ / giữ chỗ         (PENDING, REQUESTED, CREATED, HELD, RESERVED…)
 * blue  : đã duyệt / hoàn tất        (APPROVED, DEPOSIT_PAID, COMPLETED, SOLD…)
 * default: tạm dừng / ẩn             (PAUSED, DISABLED, HIDDEN, DRAFT, RELEASED…)
 * red   : âm / lỗi                   (CANCELLED, REJECTED, FAILED, EXPIRED, DEBIT)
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
  REFUND_PENDING: "gold",
  BOOKED: "gold",
  // blue — approved / in progress / completed
  APPROVED: "blue",
  DEPOSIT_PAID: "blue",
  COMPLETED: "blue",
  IN_TRANSIT: "blue",
  ALLOCATED: "blue",
  SOLD: "blue",
  CONFIRMED: "blue",
  PUBLISHED: "blue",
  REFUNDED: "blue",
  // default — paused / hidden / inactive
  PAUSED: "default",
  DISABLED: "default",
  HIDDEN: "default",
  DRAFT: "default",
  RELEASED: "default",
  UNSUBSCRIBED: "default",
  ARCHIVED: "default",
  INACTIVE: "default",
  // red — negative / failed
  CANCELLED: "red",
  NO_SHOW: "red",
  REJECTED: "red",
  FAILED: "red",
  EXPIRED: "red",
  DEBIT: "red",
};

/**
 * Canonical vi-VN labels for enum values surfaced in the admin/seller portals.
 * Unknown values fall back to the raw key so a new backend enum remains visible
 * instead of silently disappearing.
 */
export const STATUS_LABELS_VI: Record<string, string> = {
  ACTIVE: "Đang hoạt động",
  ALLOCATED: "Đã phân bổ",
  APPROVED: "Đã duyệt",
  ARCHIVED: "Đã lưu trữ",
  BOOKED: "Đã đặt lịch",
  CANCELLED: "Đã hủy",
  COMPLETED: "Hoàn thành",
  CONFIRMED: "Đã xác nhận",
  CONVERTED: "Đã chuyển đổi",
  CREATED: "Đã tạo",
  CREDIT: "Ghi có",
  DEBIT: "Ghi nợ",
  DELIVERED: "Đã giao xe",
  DEPOSIT_PAID: "Đã đặt cọc",
  DISABLED: "Đã tắt",
  DRAFT: "Bản nháp",
  EXPIRED: "Đã hết hạn",
  FAILED: "Thất bại",
  HELD: "Đang giữ",
  HIDDEN: "Đang ẩn",
  INACTIVE: "Ngừng hoạt động",
  IN_STOCK: "Sẵn kho",
  IN_TRANSIT: "Đang vận chuyển",
  NO_SHOW: "Khách vắng mặt",
  PAID: "Đã thanh toán",
  PAUSED: "Tạm dừng",
  PENDING: "Chờ xử lý",
  PENDING_DEPOSIT: "Chờ đặt cọc",
  PREORDER: "Đặt trước",
  PROCESSED: "Đã xử lý",
  PUBLISHED: "Đã xuất bản",
  REFUNDED: "Đã hoàn tiền",
  REFUND_PENDING: "Chờ hoàn tiền",
  REJECTED: "Đã từ chối",
  RELEASED: "Đã giải phóng",
  REQUESTED: "Chờ duyệt",
  RESERVED: "Đã giữ chỗ",
  RUNNING: "Đang chạy",
  SOLD: "Đã bán",
  SUBSCRIBED: "Đã đăng ký",
  SUCCEEDED: "Thành công",
  UNSUBSCRIBED: "Đã hủy đăng ký",
};

/** vi-VN display label for a backend status/enum key. */
export function statusLabelVi(status: string | null | undefined): string {
  const key = (status ?? "").trim().toUpperCase();
  if (!key) return "—";
  return STATUS_LABELS_VI[key] ?? key;
}

export type StatusTagProps = {
  status: string | null | undefined;
  /** Optional display override; defaults to the shared vi-VN enum label. */
  label?: string;
  className?: string;
};

export function StatusTag({ status, label, className }: StatusTagProps) {
  const key = (status ?? "").trim().toUpperCase();
  const tone = STATUS_TONES[key] ?? "default";
  return (
    <Tag color={tone} className={className}>
      {label ?? statusLabelVi(key)}
    </Tag>
  );
}
