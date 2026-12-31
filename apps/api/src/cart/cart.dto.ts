import { ArrayMaxSize, IsArray, IsBoolean, IsString, Matches } from 'class-validator';

export const CART_ERRORS = {
  trimInvalid: 'CART_TRIM_INVALID: Mã phiên bản xe không hợp lệ.',
  trimUnavailable: 'CART_TRIM_UNAVAILABLE: Mẫu xe này hiện không bán hoặc chưa có giá niêm yết.',
  limit: 'CART_LIMIT: Giỏ hàng đã đủ 50 xe. Hãy xóa bớt trước khi thêm.',
  itemNotFound: 'CART_ITEM_NOT_FOUND: Không tìm thấy xe trong giỏ hàng.',
  preferenceInvalid: 'CART_PREFERENCE_INVALID: Trường cartDealEmail phải là giá trị boolean (true hoặc false).',
  previewInvalid: 'CART_PREVIEW_INVALID: Danh sách phiên bản xe không hợp lệ (tối đa 50).',
  userNotFound: 'CART_USER_NOT_FOUND: Tài khoản không tồn tại.',
} as const;

export const CART_MAX_ITEMS = 50;
export const CART_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export class GuestCartPreviewDto {
  @IsArray({ message: CART_ERRORS.previewInvalid })
  @ArrayMaxSize(CART_MAX_ITEMS, { message: CART_ERRORS.previewInvalid })
  @IsString({ each: true, message: CART_ERRORS.previewInvalid })
  @Matches(CART_ID_PATTERN, { each: true, message: CART_ERRORS.previewInvalid })
  trimIds!: string[];
}

export class AddCartItemDto {
  @IsString({ message: CART_ERRORS.trimInvalid })
  @Matches(CART_ID_PATTERN, { message: CART_ERRORS.trimInvalid })
  trimId!: string;
}

export class UpdateCartPreferencesDto {
  @IsBoolean({ message: CART_ERRORS.preferenceInvalid })
  cartDealEmail!: boolean;
}
