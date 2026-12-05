import { Type } from 'class-transformer';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { NOTIFICATION_ERRORS, NOTIFICATION_MAX_PAGE_SIZE } from './notifications.constants';

export class ListNotificationsQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: NOTIFICATION_ERRORS.paginationInvalid })
  @Min(1, { message: NOTIFICATION_ERRORS.paginationInvalid })
  page?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt({ message: NOTIFICATION_ERRORS.paginationInvalid })
  @Min(1, { message: NOTIFICATION_ERRORS.paginationInvalid })
  @Max(NOTIFICATION_MAX_PAGE_SIZE, { message: NOTIFICATION_ERRORS.paginationInvalid })
  limit?: number;
}
