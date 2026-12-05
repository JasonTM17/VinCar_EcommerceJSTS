/**
 * Shared Vietnamese metadata for service bookings (đặt lịch bảo dưỡng).
 *
 * ONE source of truth for the customer storefront (/service, /me) and the
 * seller portal (/seller/service) so the same enum always reads the same
 * everywhere. Mirrors the backend contract in
 * apps/api/src/service-booking/dto.ts — never invent values beyond it.
 */

export type ServiceType = "MAINTENANCE" | "BATTERY_CHECK" | "SOFTWARE_UPDATE" | "REPAIR_INSPECTION";

export type ServiceAppointmentStatus = "BOOKED" | "CONFIRMED" | "IN_SERVICE" | "COMPLETED" | "CANCELLED";

/** Ordered picker order for the booking form. */
export const SERVICE_TYPES: ServiceType[] = ["MAINTENANCE", "BATTERY_CHECK", "SOFTWARE_UPDATE", "REPAIR_INSPECTION"];

/** Vietnamese label + honest one-line description per service type. */
export const SERVICE_TYPE_META: Record<ServiceType, { label: string; description: string }> = {
  MAINTENANCE: {
    label: "Bảo dưỡng định kỳ",
    description: "Kiểm tra tổng quát hệ thống điện, phanh, lốp và thay thế vật tư theo chu kỳ bảo dưỡng của xe.",
  },
  BATTERY_CHECK: {
    label: "Kiểm tra pin",
    description: "Đo dung lượng pin thực tế, chẩn đoán hệ thống quản lý pin (BMS) và cảnh báo suy giảm sớm.",
  },
  SOFTWARE_UPDATE: {
    label: "Cập nhật phần mềm",
    description: "Cập nhật phần mềm điều khiển xe, bản đồ và các tính năng mới nhất trực tiếp tại xưởng dịch vụ.",
  },
  REPAIR_INSPECTION: {
    label: "Kiểm tra sửa chữa",
    description: "Chẩn đoán nguyên nhân khi xe xuất hiện cảnh báo lỗi, tiếng ồn hoặc dấu hiệu vận hành bất thường.",
  },
};

export function serviceTypeLabelVi(serviceType: string): string {
  return SERVICE_TYPE_META[serviceType as ServiceType]?.label ?? "Dịch vụ khác";
}

/**
 * Status display meta. Colors follow the canonical mapping style of
 * components/admin/antd/StatusTag: gold = chờ xử lý, blue = đã duyệt /
 * đang thực hiện / hoàn tất, red = kết thúc tiêu cực. `badgeClass` is the
 * tailwind chip equivalent used by the storefront /me tab.
 */
export const SERVICE_STATUS_META: Record<ServiceAppointmentStatus, { label: string; tagColor: string; badgeClass: string }> = {
  BOOKED: {
    label: "Đã đặt lịch",
    tagColor: "gold",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  CONFIRMED: {
    label: "Đã xác nhận",
    tagColor: "blue",
    badgeClass: "bg-blue-50 text-[#0066CC] border-blue-200",
  },
  IN_SERVICE: {
    label: "Đang bảo dưỡng",
    tagColor: "blue",
    badgeClass: "bg-blue-50 text-[#0066CC] border-blue-200",
  },
  COMPLETED: {
    label: "Hoàn thành",
    tagColor: "blue",
    badgeClass: "bg-blue-50 text-[#0066CC] border-blue-200",
  },
  CANCELLED: {
    label: "Đã hủy",
    tagColor: "red",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
};

const SERVICE_STATUS_FALLBACK = {
  label: "Đang xử lý",
  tagColor: "default",
  badgeClass: "bg-slate-100 text-slate-500 border-slate-200",
};

/** Unknown future statuses degrade to a Vietnamese generic — never render the raw enum customer-facing. */
export function serviceStatusMeta(status: string) {
  return SERVICE_STATUS_META[status as ServiceAppointmentStatus] ?? SERVICE_STATUS_FALLBACK;
}

/** Mirrors the cancellable states enforced by the backend cancel endpoint. */
export const SERVICE_CANCELLABLE_STATUSES: readonly string[] = ["BOOKED", "CONFIRMED"];

/**
 * Client-side mirror of the backend cancel window (BOOKED/CONFIRMED and the
 * appointment instant still in the future). The backend remains the authority;
 * this only decides whether the cancel action is offered at all.
 */
export function canCancelServiceAppointment(status: string, scheduledAt: string): boolean {
  if (!SERVICE_CANCELLABLE_STATUSES.includes(status)) return false;
  const at = new Date(scheduledAt).getTime();
  return Number.isFinite(at) && at > Date.now();
}

/**
 * Slot dates are stored as UTC midnight of the Vietnam service day, so the
 * first 10 chars of the ISO string ARE the exact service day — rendering them
 * directly avoids the timezone shift a local-time Date formatting would risk.
 */
export function formatServiceDayVi(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const fallback = new Date(iso);
  return Number.isNaN(fallback.getTime()) ? "—" : fallback.toLocaleDateString("vi-VN");
}

/** 'YYYY-MM-DD' service day extracted from a slot date ISO string (UTC-pinned). */
export function serviceDayKey(iso: string): string {
  return iso.slice(0, 10);
}

/** Today in Vietnam's fixed UTC+7 (no DST) as 'YYYY-MM-DD' — same math as the API. */
export function vietnamTodayKey(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Exact UTC instant of a slot's Vietnam wall-clock start, using the same
 * fixed UTC+7 math as the API's scheduledAtForSlot. Slot dates are UTC
 * midnight of the service day, so slicing the ISO string is exact in any
 * browser timezone.
 */
export function serviceSlotInstantMs(dateIso: string, startTime: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIso);
  const time = /^(\d{2}):(\d{2})$/.exec(startTime);
  if (!match || !time) return Number.NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(time[1]) - 7, Number(time[2]));
}

/** True when the slot's Vietnam start time has already passed — the backend rejects those bookings. */
export function isServiceSlotPast(dateIso: string, startTime: string): boolean {
  const instant = serviceSlotInstantMs(dateIso, startTime);
  return Number.isFinite(instant) && instant <= Date.now();
}
