"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, PenLine, Pencil, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { ApiError, apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { ReviewForm } from "./ReviewForm";
import { ReviewEditForm } from "./ReviewEditForm";
import { ReviewDeleteConfirm } from "./ReviewDeleteConfirm";
import { ReviewList, ReviewPagination } from "./ReviewList";
import { ReviewSummary } from "./ReviewSummary";
import { reviewMutationErrorMessageVi } from "./review-utils";
import {
  REVIEW_PAGE_SIZE,
  type OwnedReviewListItem,
  type OwnedReviewResponse,
  type ReviewListResponse,
  type VehicleReview,
} from "./review-types";

interface ReviewsSectionProps {
  modelId: string;
  vehicleSlug: string;
}

const OWN_REVIEW_STATUS_STYLE: Record<string, { label: string; badgeClass: string }> = {
  PUBLISHED: {
    label: "Đang hiển thị",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  HIDDEN: {
    label: "Đang ẩn",
    badgeClass: "border-black/10 bg-black/[0.04] text-[#666666]",
  },
};

function ReviewSummarySkeleton() {
  return (
    <div aria-hidden="true" className="animate-pulse rounded-[24px] bg-white p-6 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-7">
      <div className="h-12 w-24 rounded-xl bg-black/[0.07]" />
      <div className="mt-4 h-5 w-36 rounded-full bg-black/[0.07]" />
      <div className="mt-8 space-y-3">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="grid grid-cols-[3rem_1fr_2rem] items-center gap-3">
            <div className="h-3 rounded-full bg-black/[0.07]" />
            <div className="h-2 rounded-full bg-black/[0.07]" />
            <div className="h-3 rounded-full bg-black/[0.07]" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ReviewsSection({ modelId, vehicleSlug }: ReviewsSectionProps) {
  const { token, loading: authLoading, logout } = useAuth();
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState<ReviewListResponse | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState("");
  // Owner identification: GET /me/reviews is the only honest ownership source —
  // the public list deliberately exposes masked names and no user ids.
  // `null` means "unknown yet" (still loading or never fetched); a failed fetch
  // degrades the section to the legacy create-only surface instead of guessing.
  const [ownReviews, setOwnReviews] = useState<OwnedReviewListItem[] | null>(null);
  const [ownResolved, setOwnResolved] = useState(false);
  const [ownReloadKey, setOwnReloadKey] = useState(0);
  const [editingOwn, setEditingOwn] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VehicleReview | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const formCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    setListError("");

    apiFetch<ReviewListResponse>(
      `/vehicles/${encodeURIComponent(modelId)}/reviews?page=${page}&limit=${REVIEW_PAGE_SIZE}`,
    )
      .then((response) => {
        if (!cancelled) setPayload(response);
      })
      .catch((error) => {
        if (cancelled) return;
        // A failed page is not an empty page: drop stale data and render the retry state.
        setPayload(null);
        setListError(apiErrorMessageVi(error));
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [modelId, page, reloadKey]);

  useEffect(() => {
    if (!token) {
      setOwnReviews(null);
      setOwnResolved(false);
      return;
    }
    let cancelled = false;
    apiFetch<OwnedReviewListItem[]>("/me/reviews", { token })
      .then((rows) => {
        if (cancelled) return;
        setOwnReviews(Array.isArray(rows) ? rows : []);
        setOwnResolved(true);
      })
      .catch(() => {
        if (cancelled) return;
        // Ownership stays unknown: the section keeps the legacy create-only
        // surface, and a duplicate create still fails honestly with the
        // server's verbatim REVIEW_ALREADY_EXISTS message.
        setOwnReviews(null);
        setOwnResolved(true);
      });

    return () => {
      cancelled = true;
    };
  }, [token, ownReloadKey]);

  useEffect(() => {
    if (editingOwn) formCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [editingOwn]);

  function retry() {
    setReloadKey((current) => current + 1);
  }

  function reloadOwn() {
    setOwnReloadKey((current) => current + 1);
  }

  function handleCreated() {
    setFormOpen(false);
    setNotice("Đã gửi đánh giá.");
    // Until the owner refetch resolves, the card falls back to its spinner —
    // showing the "Viết đánh giá" button again for a user who just reviewed
    // would be a lie the server would reject with REVIEW_ALREADY_EXISTS.
    setOwnResolved(false);
    reloadOwn();
    if (page !== 1) setPage(1);
    else retry();
  }

  function handleAuthExpired() {
    setNotice("");
    logout();
  }

  // The composite unique key caps ownership at one review per model, so the
  // first match is the only possible one.
  const ownReview = ownReviews?.find((review) => review.vehicleModelId === modelId) ?? null;
  const ownReviewIds = ownReview ? new Set([ownReview.id]) : undefined;

  function startEditOwn() {
    setNotice("");
    setFormOpen(false);
    setEditingOwn(true);
  }

  function handleUpdated(updated: OwnedReviewResponse) {
    // The PATCH response is authoritative but does not embed the vehicle model;
    // merging preserves it. Moderation status is part of the response, so a
    // HIDDEN review never flips to looking published after an edit.
    setOwnReviews((current) =>
      current ? current.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)) : current,
    );
    setEditingOwn(false);
    setNotice("Đã cập nhật đánh giá.");
    retry();
  }

  function requestDeleteOwn(review: VehicleReview) {
    setNotice("");
    setDeleteError("");
    setDeleteTarget(review);
  }

  async function confirmDeleteOwn() {
    if (!token || !deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      await apiFetch(`/reviews/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE", token });
      setOwnReviews((current) => (current ? current.filter((row) => row.id !== deleteTarget.id) : current));
      setEditingOwn(false);
      setDeleteTarget(null);
      setNotice("Đã xóa đánh giá.");
      retry();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) handleAuthExpired();
      setDeleteError(reviewMutationErrorMessageVi(error));
    } finally {
      setDeleteBusy(false);
    }
  }

  const loginHref = `/login?next=${encodeURIComponent(`/vehicles/${vehicleSlug}`)}`;
  const ownStatusBadge = ownReview
    ? (OWN_REVIEW_STATUS_STYLE[ownReview.status] ?? {
        // Unknown future moderation states degrade to a Vietnamese generic —
        // never render the raw API enum customer-facing.
        label: "Đang xử lý",
        badgeClass: "border-black/10 bg-black/[0.04] text-[#666666]",
      })
    : null;

  return (
    <section id="reviews" className="border-t border-black/[0.04] bg-[#F2F2F2] px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
      <div className="mx-auto max-w-[1280px]">
        <div className="relative mb-12 pt-8">
          <span aria-hidden="true" className="pointer-events-none absolute -left-2 -top-4 z-0 select-none text-[88px] font-extrabold leading-[0.88] tracking-[-0.04em] text-[#E2E2E2] sm:text-[120px]">
            04
          </span>
          <div className="relative z-10 pl-4 sm:pl-8">
            <p className="mb-3 text-[11px] font-bold tracking-[0.08em] text-[#FF1B2D]">Đánh giá</p>
            <h2 className="text-2xl leading-[1.15] tracking-[-0.015em] text-[#111111] sm:text-3xl lg:text-[36px]">
              <span className="font-extrabold">Từ khách </span>
              <span className="font-light">đã mua xe</span>
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            {payload ? <ReviewSummary aggregate={payload.aggregate} /> : null}
            {!payload && !listError ? <ReviewSummarySkeleton /> : null}

            <div ref={formCardRef} className="mt-6 rounded-[24px] bg-white p-5 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-6">
              {authLoading || (token && !ownResolved) ? (
                <div className="flex min-h-12 items-center justify-center" aria-live="polite">
                  <Loader2 className="h-5 w-5 animate-spin text-[#FF1B2D]" aria-hidden="true" />
                  <span className="sr-only">Đang kiểm tra đăng nhập</span>
                </div>
              ) : token ? (
                <>
                  {notice ? (
                    <p role="status" className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
                      {notice}
                    </p>
                  ) : null}
                  {ownReview && editingOwn ? (
                    <ReviewEditForm
                      reviewId={ownReview.id}
                      token={token}
                      initialRating={ownReview.rating}
                      initialTitle={ownReview.title}
                      initialBody={ownReview.body}
                      onUpdated={handleUpdated}
                      onCancel={() => setEditingOwn(false)}
                      onAuthExpired={handleAuthExpired}
                    />
                  ) : ownReview ? (
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-bold tracking-[0.04em] text-[#666666]">Đánh giá của bạn</p>
                        {ownStatusBadge ? (
                          <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-[0.02em] ${ownStatusBadge.badgeClass}`}>
                            {ownStatusBadge.label}
                          </span>
                        ) : null}
                      </div>
                      {ownReview.title ? (
                        <p className="mt-3 break-words text-sm font-extrabold leading-snug text-[#111111]">{ownReview.title}</p>
                      ) : null}
                      <p className="mt-2 line-clamp-4 whitespace-pre-line break-words text-sm leading-relaxed text-[#555555]">
                        {ownReview.body}
                      </p>
                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={startEditOwn}
                          className="inline-flex items-center gap-1.5 rounded-full border border-black/15 px-4 py-2.5 text-xs font-bold tracking-[0.03em] transition hover:border-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1B2D] focus-visible:ring-offset-2"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteOwn(ownReview)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-red-200 px-4 py-2.5 text-xs font-bold tracking-[0.03em] text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1B2D] focus-visible:ring-offset-2"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Xóa
                        </button>
                      </div>
                    </div>
                  ) : formOpen ? (
                    <ReviewForm
                      modelId={modelId}
                      token={token}
                      onCreated={handleCreated}
                      onCancel={() => setFormOpen(false)}
                      onAuthExpired={handleAuthExpired}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setNotice("");
                        setFormOpen(true);
                      }}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#FF1B2D] px-6 py-3.5 text-xs font-bold tracking-[0.03em] text-white transition hover:bg-[#D91122] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1B2D] focus-visible:ring-offset-2"
                    >
                      <PenLine className="h-4 w-4" aria-hidden="true" />
                      Viết đánh giá
                    </button>
                  )}
                </>
              ) : (
                <Link
                  href={loginHref}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#111111] px-6 py-3.5 text-xs font-bold tracking-[0.03em] transition hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1B2D] focus-visible:ring-offset-2"
                >
                  <PenLine className="h-4 w-4" aria-hidden="true" />
                  Đăng nhập để đánh giá
                </Link>
              )}
            </div>
          </div>

          <div className="lg:col-span-8">
            {listError ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center rounded-[24px] bg-white p-8 text-center shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)]">
                <p role="alert" className="max-w-md text-sm font-semibold leading-relaxed text-red-700">
                  {listError}
                </p>
                <button
                  type="button"
                  onClick={retry}
                  className="mt-5 rounded-full border border-[#111111] px-6 py-3 text-xs font-bold tracking-[0.03em] transition hover:bg-[#111111] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1B2D] focus-visible:ring-offset-2"
                >
                  Thử lại
                </button>
              </div>
            ) : payload ? (
              <>
                <ReviewList
                  reviews={payload.data}
                  loading={listLoading}
                  ownReviewIds={ownReviewIds}
                  onEditOwn={startEditOwn}
                  onDeleteOwn={requestDeleteOwn}
                />
                <ReviewPagination
                  page={payload.meta.page}
                  pages={payload.meta.pages}
                  loading={listLoading}
                  onPageChange={setPage}
                />
              </>
            ) : (
              <div className="flex min-h-[240px] items-center justify-center rounded-[24px] bg-white p-8 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)]" aria-live="polite">
                <Loader2 className="h-6 w-6 animate-spin text-[#FF1B2D]" aria-hidden="true" />
                <span className="sr-only">Đang tải đánh giá</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {deleteTarget ? (
        <ReviewDeleteConfirm
          busy={deleteBusy}
          errorText={deleteError}
          onCancel={() => {
            if (!deleteBusy) {
              setDeleteTarget(null);
              setDeleteError("");
            }
          }}
          onConfirm={() => void confirmDeleteOwn()}
        />
      ) : null}
    </section>
  );
}
