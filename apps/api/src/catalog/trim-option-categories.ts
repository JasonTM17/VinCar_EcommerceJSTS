export const TRIM_OPTION_CATEGORY_ACCESSORY = 'ACCESSORY';
export const TRIM_OPTION_CATEGORY_INSURANCE = 'INSURANCE';

export const TRIM_OPTION_CATEGORIES = [TRIM_OPTION_CATEGORY_ACCESSORY, TRIM_OPTION_CATEGORY_INSURANCE] as const;
export type TrimOptionCategory = (typeof TRIM_OPTION_CATEGORIES)[number];

/** Stable machine prefix + vi-VN explanation for trust-boundary validation failures. */
export const TRIM_OPTION_CATEGORY_INVALID_VI =
  'TRIM_OPTION_CATEGORY_INVALID: Danh mục tùy chọn chỉ hỗ trợ ACCESSORY hoặc INSURANCE.';
