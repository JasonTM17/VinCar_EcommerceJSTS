import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export const SERVICE_TYPES = ['MAINTENANCE', 'BATTERY_CHECK', 'SOFTWARE_UPDATE', 'REPAIR_INSPECTION'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_APPOINTMENT_STATUSES = ['BOOKED', 'CONFIRMED', 'IN_SERVICE', 'COMPLETED', 'CANCELLED'] as const;
export type ServiceAppointmentStatus = (typeof SERVICE_APPOINTMENT_STATUSES)[number];

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Broad Vietnam plate shape (for example 30A-123.45 or 29-C1 123.45) without rejecting valid regional variants. */
const VEHICLE_PLATE_PATTERN = /^[0-9A-Z][0-9A-Z .-]{2,19}$/i;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimUpper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const trimLower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

export class CreateServiceBookingDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  dealerId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(64)
  slotId!: string;

  @IsIn([...SERVICE_TYPES])
  serviceType!: ServiceType;

  @Transform(trimUpper)
  @IsString()
  @MinLength(4)
  @MaxLength(20)
  @Matches(VEHICLE_PLATE_PATTERN, { message: 'vehiclePlate must look like a Vietnamese license plate' })
  vehiclePlate!: string;

  @Transform(trimLower)
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Matches(SLUG_PATTERN, { message: 'modelSlug must be a lowercase slug' })
  modelSlug!: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ListSellingServiceBookingsQueryDto {
  /** ADMIN must name this; SELLER/DEALER_MANAGER are pinned server-side. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  dealerId?: string;

  @IsOptional()
  @IsIn([...SERVICE_APPOINTMENT_STATUSES])
  status?: ServiceAppointmentStatus;
}

export class ServiceBookingDealerScopeQueryDto {
  /** Required for ADMIN mutations; ignored/pinned for SELLER and DEALER_MANAGER. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  dealerId?: string;
}
