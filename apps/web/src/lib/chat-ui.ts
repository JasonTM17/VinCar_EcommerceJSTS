const GENERAL_SUGGESTIONS = ["Xe dưới 700 triệu", "Xe 7 chỗ", "So sánh LV-Sport GT và LV-7 MPV", "Đăng ký lái thử"] as const;

const VEHICLE_SUGGESTIONS = ["Giá niêm yết của xe này", "Tầm hoạt động và pin", "Bảo hành pin", "Đăng ký lái thử"] as const;

/** Published vehicle slug from a storefront path. Query strings and other routes return null. */
export function vehicleSlugFromPath(pathname: string | null | undefined): string | null {
  const match = /^\/vehicles\/([a-z0-9-]+)\/?$/i.exec((pathname ?? "").split("?")[0] ?? "");
  return match ? match[1].toLowerCase() : null;
}

/** Starter prompts. On a vehicle page they ask about that car; elsewhere they stay general. */
export function chatSuggestions(pathname: string | null | undefined): readonly string[] {
  return vehicleSlugFromPath(pathname) ? VEHICLE_SUGGESTIONS : GENERAL_SUGGESTIONS;
}
