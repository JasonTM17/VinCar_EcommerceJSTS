/** Editable scalar/relation fields of a promotion through PATCH /admin/promotions/:id. */
export const PROMOTION_EDITABLE_FIELDS = [
  'code',
  'name',
  'description',
  'discountType',
  'discountValue',
  'maxDiscountVnd',
  'minVehiclePriceVnd',
  'startsAt',
  'endsAt',
  'stacking',
  'status',
  'modelIds',
  'excludedTrimIds',
] as const;

export type PromotionEditableField = (typeof PROMOTION_EDITABLE_FIELDS)[number];

export const PROMOTION_ERRORS = {
  notFound: 'PROMOTION_NOT_FOUND: Không tìm thấy chương trình ưu đãi.',
  nothingToUpdate: 'PROMOTION_NOTHING_TO_UPDATE: Vui lòng cung cấp ít nhất một nội dung cần cập nhật.',
  windowInvalid: 'PROMOTION_WINDOW_INVALID: Thời điểm kết thúc phải sau thời điểm bắt đầu.',
  codeConflict: 'PROMOTION_CODE_CONFLICT: Mã chương trình ưu đãi đã tồn tại. Vui lòng chọn mã khác.',
  modelsInvalid: 'PROMOTION_MODELS_INVALID: Danh sách mẫu xe áp dụng chứa mẫu xe không tồn tại.',
  trimsInvalid: 'PROMOTION_TRIMS_INVALID: Danh sách phiên bản loại trừ chứa phiên bản không tồn tại.',
  codeInvalid: 'PROMOTION_CODE_INVALID: Mã chương trình phải là chuỗi có ít nhất 3 ký tự.',
  nameInvalid: 'PROMOTION_NAME_INVALID: Tên chương trình phải là một chuỗi.',
  descriptionInvalid: 'PROMOTION_DESCRIPTION_INVALID: Mô tả chương trình phải là một chuỗi.',
  discountTypeInvalid: 'PROMOTION_DISCOUNT_TYPE_INVALID: Loại giảm giá phải là PERCENTAGE hoặc FIXED.',
  discountValueInvalid:
    'PROMOTION_DISCOUNT_VALUE_INVALID: Giá trị giảm phải là số nguyên không âm (điểm cơ sở với PERCENTAGE, VND với FIXED).',
  maxDiscountInvalid: 'PROMOTION_MAX_DISCOUNT_INVALID: Mức giảm tối đa phải là số nguyên không âm tính bằng VND.',
  minVehiclePriceInvalid: 'PROMOTION_MIN_VEHICLE_PRICE_INVALID: Giá xe tối thiểu phải là số nguyên không âm tính bằng VND.',
  startsAtInvalid: 'PROMOTION_STARTS_AT_INVALID: Thời điểm bắt đầu phải là một chuỗi ngày giờ hợp lệ.',
  endsAtInvalid: 'PROMOTION_ENDS_AT_INVALID: Thời điểm kết thúc phải là một chuỗi ngày giờ hợp lệ.',
  stackingInvalid: 'PROMOTION_STACKING_INVALID: Kiểu cộng dồn phải là EXCLUSIVE hoặc STACKABLE.',
  statusInvalid: 'PROMOTION_STATUS_INVALID: Trạng thái phải là ACTIVE hoặc DISABLED.',
  modelIdsInvalid: 'PROMOTION_MODEL_IDS_INVALID: Danh sách mẫu xe áp dụng phải là mảng không trùng lặp, tối đa 50 mẫu xe.',
  excludedTrimIdsInvalid:
    'PROMOTION_EXCLUDED_TRIM_IDS_INVALID: Danh sách phiên bản loại trừ phải là mảng không trùng lặp, tối đa 50 phiên bản.',
} as const;
