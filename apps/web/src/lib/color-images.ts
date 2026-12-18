export const DERIVED_COLOR_IMAGE_ROOT = "/assets/cars/color-illustrations/";
export const DERIVED_COLOR_IMAGE_LABEL = "Ảnh catalog · minh họa màu";
export const DERIVED_COLOR_IMAGE_DESCRIPTION =
  "Ảnh minh họa được tạo từ ảnh catalog để xem trước màu; không phải ảnh chụp chính hãng cho từng màu sơn.";

/** Only local, known derived WebP assets receive the illustration label. */
export function isDerivedColorImage(src?: string | null): boolean {
  const value = src?.trim() ?? "";
  return new RegExp(`^${DERIVED_COLOR_IMAGE_ROOT}[a-z0-9-]+\\.webp(?:[?#].*)?$`).test(value);
}
