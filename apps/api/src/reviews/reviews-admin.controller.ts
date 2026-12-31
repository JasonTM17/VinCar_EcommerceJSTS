import { Body, Controller, Delete, Get, Header, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListAdminReviewsQueryDto, ReplyReviewDto } from './dto';
import { REVIEW_ERRORS } from './reviews.constants';
import { ReviewsService, type AuthUser } from './reviews.service';

/** Private browser cache with mandatory server revalidation (see handler note). */
export const REVIEWS_PSYCHOLOGY_CACHE_CONTROL = 'private, no-cache';

/** Hiding a review is only allowed with an operator reason (3-200 characters). */
export class HideReviewDto {
  @IsString()
  @MinLength(3, { message: REVIEW_ERRORS.reasonRequired })
  @MaxLength(200, { message: REVIEW_ERRORS.reasonRequired })
  reason!: string;
}

@Controller('admin/reviews')
@UseGuards(AuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListAdminReviewsQueryDto) {
    return this.reviews.listForAdmin(user, query);
  }

  /** Deep customer-psychology synthesis over published verified reviews. */
  @Get('psychology')
  // Browser may store only in this user's private cache and must revalidate
  // every reuse; private blocks shared caches, no-cache forces guards/roles,
  // service gates and moderation/reply changes to be re-evaluated first. A 304
  // is produced by Express only after the handler succeeds and the ETag matches.
  @Header('Cache-Control', REVIEWS_PSYCHOLOGY_CACHE_CONTROL)
  psychology(@CurrentUser() user: AuthUser) {
    return this.reviews.psychologyReport(user);
  }

  @Patch(':id/hide')
  hide(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: HideReviewDto) {
    return this.reviews.hideForAdmin(user, id, dto.reason);
  }

  @Patch(':id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviews.publishForAdmin(user, id);
  }

  /** Creates or replaces the official storefront reply; plain text, trimmed. */
  @Patch(':id/reply')
  reply(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReplyReviewDto) {
    return this.reviews.replyForAdmin(user, id, dto.reply);
  }

  @Delete(':id/reply')
  removeReply(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.reviews.removeReplyForAdmin(user, id);
  }
}
