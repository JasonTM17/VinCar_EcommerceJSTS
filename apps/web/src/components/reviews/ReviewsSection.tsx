"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, PenLine } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { ReviewForm } from "./ReviewForm";
import { ReviewList, ReviewPagination } from "./ReviewList";
import { ReviewSummary } from "./ReviewSummary";
import { REVIEW_PAGE_SIZE, type ReviewListResponse } from "./review-types";

interface ReviewsSectionProps {
  modelId: string;
  vehicleSlug: string;
}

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

  function retry() {
    setReloadKey((current) => current + 1);
  }

  function handleCreated() {
    setFormOpen(false);
    setNotice("Đã gửi đánh giá.");
    if (page !== 1) setPage(1);
    else retry();
  }

  function handleAuthExpired() {
    setNotice("");
    logout();
  }

  const loginHref = `/login?next=${encodeURIComponent(`/vehicles/${vehicleSlug}`)}`;

  // The public list deliberately exposes only masked reviewer names, and the API
  // has no /me/reviews own-list endpoint. Owner edit/delete controls therefore
  // cannot be identified honestly on this page and are intentionally absent.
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

            <div className="mt-6 rounded-[24px] bg-white p-5 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-6">
              {authLoading ? (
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
                  {formOpen ? (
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
                <ReviewList reviews={payload.data} loading={listLoading} />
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
    </section>
  );
}
