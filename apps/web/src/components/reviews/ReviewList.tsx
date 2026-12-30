import { ChevronLeft, ChevronRight, Loader2, Pencil, Trash2 } from "lucide-react";
import { REVIEW_REPLY_LABEL, type VehicleReview } from "./review-types";
import { formatReviewDateVi, formatReviewDateTimeVi, normalizeAdminReply } from "./review-utils";
import { StarRating } from "./StarRating";

interface ReviewListProps {
  reviews: VehicleReview[];
  loading: boolean;
  /** Ids of the signed-in customer's own reviews (matched via GET /me/reviews);
   * edit/delete affordances render on those rows only, never on anyone else's. */
  ownReviewIds?: ReadonlySet<string>;
  onEditOwn?: (review: VehicleReview) => void;
  onDeleteOwn?: (review: VehicleReview) => void;
}

export function ReviewList({ reviews, loading, ownReviewIds, onEditOwn, onDeleteOwn }: ReviewListProps) {
  if (!loading && reviews.length === 0) {
    return (
      <div className="flex min-h-[240px] items-center justify-center rounded-[24px] bg-white p-8 text-center shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)]">
        <p className="text-sm font-semibold text-[#666666]">Chưa có đánh giá</p>
      </div>
    );
  }

  return (
    <div className="relative min-h-[240px] overflow-hidden rounded-[24px] bg-white shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)]">
      {loading ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/75" aria-live="polite">
          <Loader2 className="h-6 w-6 animate-spin text-[#D01828]" aria-hidden="true" />
          <span className="sr-only">Đang tải đánh giá</span>
        </div>
      ) : null}
      <ul className={`divide-y divide-black/[0.06] transition-opacity ${loading ? "opacity-35" : ""}`}>
        {reviews.map((review) => {
          const date = formatReviewDateVi(review.createdAt);
          const isOwn = ownReviewIds?.has(review.id) === true && onEditOwn != null && onDeleteOwn != null;
          const adminReply = normalizeAdminReply(review.adminReply);
          const replyDate = adminReply && review.adminRepliedAt ? formatReviewDateTimeVi(review.adminRepliedAt) : "";
          return (
            <li key={review.id}>
              <article className="p-5 sm:p-7">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <p className="text-sm font-extrabold text-[#111111]">{review.reviewerDisplayName}</p>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-bold tracking-[0.02em] text-emerald-700">
                    Đã mua xe
                  </span>
                  {isOwn ? (
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Sửa đánh giá của bạn"
                        onClick={() => onEditOwn(review)}
                        className="inline-flex items-center gap-1 rounded-full border border-black/15 px-2.5 py-1 text-[10px] font-bold text-[#444444] transition hover:border-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        Sửa
                      </button>
                      <button
                        type="button"
                        aria-label="Xóa đánh giá của bạn"
                        onClick={() => onDeleteOwn(review)}
                        className="inline-flex items-center gap-1 rounded-full border border-red-200 px-2.5 py-1 text-[10px] font-bold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Xóa
                      </button>
                    </span>
                  ) : null}
                  {date ? (
                    <time dateTime={review.createdAt} className="ml-auto text-xs tabular-nums text-[#666666]">
                      {date}
                    </time>
                  ) : null}
                </div>
                <StarRating rating={review.rating} className="mt-3" />
                {review.title ? (
                  <h3 className="mt-3 break-words text-base font-extrabold leading-snug text-[#111111]">{review.title}</h3>
                ) : null}
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-[#555555]">{review.body}</p>
                {adminReply ? (
                  <div className="mt-4 rounded-2xl border border-l-4 border-[#D01828]/15 border-l-[#D01828] bg-[#FFF8F8] px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <p className="text-xs font-extrabold tracking-[0.02em] text-[#111111]">{REVIEW_REPLY_LABEL}</p>
                      {replyDate ? (
                        <time dateTime={review.adminRepliedAt ?? undefined} className="text-[11px] tabular-nums text-[#666666]">
                          {replyDate}
                        </time>
                      ) : null}
                    </div>
                    <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-[#444444]">{adminReply}</p>
                  </div>
                ) : null}
              </article>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface ReviewPaginationProps {
  page: number;
  pages: number;
  loading: boolean;
  onPageChange: (page: number) => void;
}

export function ReviewPagination({ page, pages, loading, onPageChange }: ReviewPaginationProps) {
  if (pages <= 1) return null;

  return (
    <nav aria-label="Phân trang đánh giá" className="mt-5 flex items-center justify-between gap-3">
      <button
        type="button"
        aria-label="Trang trước"
        disabled={loading || page <= 1}
        onClick={() => onPageChange(page - 1)}
        className="inline-flex items-center gap-2 rounded-full border border-black/15 bg-white px-4 py-2.5 text-xs font-bold tracking-[0.03em] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-black/15 disabled:hover:text-inherit"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        Trước
      </button>
      <p className="text-xs font-bold tabular-nums tracking-[0.03em] text-[#666666]" aria-live="polite">
        Trang {page}/{pages}
      </p>
      <button
        type="button"
        aria-label="Trang sau"
        disabled={loading || page >= pages}
        onClick={() => onPageChange(page + 1)}
        className="inline-flex items-center gap-2 rounded-full border border-black/15 bg-white px-4 py-2.5 text-xs font-bold tracking-[0.03em] transition hover:border-[#D01828] hover:text-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-black/15 disabled:hover:text-inherit"
      >
        Sau
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
