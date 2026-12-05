/**
 * Home test-drive (lái thử tại nhà) client helpers. Mirrors the API contract
 * in apps/api/src/test-drives: the same field caps, the same requiredness
 * rules, and vi-VN messages worded like the server family — so a client-side
 * failure reads exactly like what the server would have said, without a
 * wasted round trip.
 */

export const TEST_DRIVE_DELIVERY_MODES = ["AT_DEALER", "AT_HOME"] as const;
export type TestDriveDeliveryMode = (typeof TEST_DRIVE_DELIVERY_MODES)[number];

/** Customer-facing labels. Raw enum codes never render in the vi-VN UI. */
export const DELIVERY_MODE_LABEL: Record<TestDriveDeliveryMode, string> = {
  AT_DEALER: "Tại showroom",
  AT_HOME: "Tại nhà",
};

/** Caps mirror @MaxLength on BookTestDriveDto — keep in sync. */
export const HOME_FIELD_CAPS = {
  homeAddress: 200,
  homeWard: 80,
  homeDistrict: 80,
  homeCity: 80,
} as const;

export interface HomeAddressFields {
  homeAddress: string;
  homeWard: string;
  homeDistrict: string;
  homeCity: string;
}

const REQUIRED_MESSAGES: Record<keyof HomeAddressFields, string> = {
  homeAddress: "Vui lòng nhập địa chỉ nhận xe lái thử (số nhà, đường/phố).",
  homeWard: "Vui lòng nhập phường/xã nhận xe lái thử.",
  homeDistrict: "Vui lòng nhập quận/huyện nhận xe lái thử.",
  homeCity: "Vui lòng nhập tỉnh/thành phố nhận xe lái thử.",
};

const TOO_LONG_MESSAGES: Record<keyof HomeAddressFields, string> = {
  homeAddress: `Địa chỉ nhận xe tối đa ${HOME_FIELD_CAPS.homeAddress} ký tự.`,
  homeWard: `Phường/xã tối đa ${HOME_FIELD_CAPS.homeWard} ký tự.`,
  homeDistrict: `Quận/huyện tối đa ${HOME_FIELD_CAPS.homeDistrict} ký tự.`,
  homeCity: `Tỉnh/thành phố tối đa ${HOME_FIELD_CAPS.homeCity} ký tự.`,
};

const FIELD_ORDER: (keyof HomeAddressFields)[] = ["homeAddress", "homeWard", "homeDistrict", "homeCity"];

/**
 * Returns the first vi-VN validation error for the AT_HOME address parts, or
 * null when the payload is bookable. Whitespace-only input counts as missing
 * — same rule as the server, which trims before requiring.
 */
export function validateHomeAddressVi(fields: HomeAddressFields): string | null {
  for (const key of FIELD_ORDER) {
    if (!fields[key].trim()) return REQUIRED_MESSAGES[key];
  }
  for (const key of FIELD_ORDER) {
    if (fields[key].trim().length > HOME_FIELD_CAPS[key]) return TOO_LONG_MESSAGES[key];
  }
  return null;
}

/** One-line rendering of the stored parts, skipping empties defensively. */
export function formatHomeAddress(parts: Partial<HomeAddressFields>): string {
  return [parts.homeAddress, parts.homeWard, parts.homeDistrict, parts.homeCity]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter((part) => part.length > 0)
    .join(", ");
}

/**
 * Honest arrangement copy — the business confirms coverage per booking, so
 * the UI must never promise a service area or a fee structure up front.
 */
export const AT_HOME_ARRANGEMENT_NOTE = "Nhân viên sẽ liên hệ xác nhận thời gian và khu vực phục vụ.";
