import { BadRequestException, Body, Headers, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TEST_DRIVE_DELIVERY_MODES, TestDriveService } from './test-drive.service';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class BookTestDriveDto {
  @IsString()
  @MaxLength(64)
  dealerId!: string;

  @IsString()
  @MaxLength(64)
  slotId!: string;

  @IsString()
  @MaxLength(80)
  modelSlug!: string;

  /**
   * Optional — absent means AT_DEALER, matching every legacy client. The
   * cross-field rules (AT_HOME requires the four address parts; AT_DEALER
   * strips them) live in the service so they can fail with machine-prefixed
   * vi-VN messages instead of class-validator's English sentences.
   */
  @IsOptional()
  @IsIn([...TEST_DRIVE_DELIVERY_MODES])
  deliveryMode?: string;

  /** Street-level address line, e.g. "Số 12 ngõ 34 đường Láng". */
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  homeAddress?: string;

  /** Phường/xã. */
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  homeWard?: string;

  /** Quận/huyện. */
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  homeDistrict?: string;

  /** Tỉnh/thành phố. */
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  homeCity?: string;
}

@Controller()
export class TestDriveController {
  constructor(private readonly testDrives: TestDriveService) {}

  @Get('test-drive-slots')
  slots(@Query('dealerId') dealerId: string | undefined, @Query('date') date?: string) {
    // Without a dealerId Prisma would list every dealer's slots, so fail closed instead.
    if (!dealerId) throw new BadRequestException('dealerId is required');
    return this.testDrives.listSlots(dealerId, date);
  }

  @Get('me/test-drives')
  @UseGuards(AuthGuard)
  mine(@CurrentUser() user: { sub: string }) {
    return this.testDrives.listForUser(user.sub);
  }

  @Post('test-drives')
  @UseGuards(AuthGuard)
  book(@CurrentUser() user: { sub: string }, @Body() dto: BookTestDriveDto, @Headers('x-growth-session') session?: string) {
    return this.testDrives.book(user.sub, dto, session);
  }

  @Post('test-drives/:id/cancel')
  @UseGuards(AuthGuard)
  cancel(@CurrentUser() user: { sub: string }, @Param('id') id: string) {
    return this.testDrives.cancel(user.sub, id);
  }
}
