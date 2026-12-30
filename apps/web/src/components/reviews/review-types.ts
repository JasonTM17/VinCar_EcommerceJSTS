export const REVIEW_PAGE_SIZE = 5;
export const REVIEW_TITLE_MAX_LENGTH = 120;
export const REVIEW_BODY_MAX_LENGTH = 2_000;
export const REVIEW_REPLY_MIN_LENGTH = 3;
export const REVIEW_REPLY_MAX_LENGTH = 1_000;
export const REVIEW_REPLY_LABEL = "Phản hồi từ Lạc Việt EV";

export type VehicleReview = {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  reviewerDisplayName: string;
  adminReply: string | null;
  adminRepliedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ReviewAggregate = {
  averageRating: number;
  count: number;
  distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
};

export type ReviewListResponse = {
  data: VehicleReview[];
  aggregate: ReviewAggregate;
  meta: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
};

export type OwnedReviewResponse = VehicleReview & {
  vehicleModelId: string;
  status: string;
};

/**
 * Row of GET /me/reviews: the owned review plus the vehicle model it belongs
 * to. The composite unique key caps ownership at one review per model, and
 * HIDDEN rows stay visible here with their honest moderation status.
 */
export type OwnedReviewListItem = OwnedReviewResponse & {
  vehicleModel: {
    id: string;
    name: string;
    slug: string;
  };
};
