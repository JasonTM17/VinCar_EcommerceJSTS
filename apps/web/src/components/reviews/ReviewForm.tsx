"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { Loader2, Star } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api";
import {
  REVIEW_BODY_MAX_LENGTH,
  REVIEW_TITLE_MAX_LENGTH,
  type OwnedReviewResponse,
} from "./review-types";
import { reviewMutationErrorMessageVi } from "./review-utils";

const RATING_VALUES = [1, 2, 3, 4, 5] as const;
const RATING_REQUIRED = "Chọn số sao.";
const BODY_REQUIRED = "Nhập nội dung đánh giá.";

type ReviewFieldErrors = {
  rating?: string;
  body?: string;
};

interface ReviewFormProps {
  modelId: string;
  token: string;
  onCreated: () => void;
  onCancel: () => void;
  onAuthExpired: () => void;
}

export function ReviewForm({ modelId, token, onCreated, onCancel, onAuthExpired }: ReviewFormProps) {
  const baseId = useId();
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ReviewFieldErrors>({});
  const firstRatingRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  function clearFieldError(field: keyof ReviewFieldErrors) {
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function validateForm() {
    const errors: ReviewFieldErrors = {};
    if (rating < 1 || rating > 5) errors.rating = RATING_REQUIRED;
    if (!body.trim()) errors.body = BODY_REQUIRED;
    setFieldErrors(errors);
    return errors;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const errors = validateForm();
    if (Object.keys(errors).length > 0) {
      if (errors.rating) firstRatingRef.current?.focus();
      else bodyRef.current?.focus();
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    setSubmitting(true);
    setServerError("");
    try {
      await apiFetch<OwnedReviewResponse>(`/vehicles/${encodeURIComponent(modelId)}/reviews`, {
        method: "POST",
        token,
        body: JSON.stringify({
          rating,
          ...(trimmedTitle ? { title: trimmedTitle } : {}),
          body: trimmedBody,
        }),
      });
      setRating(0);
      setHoverRating(0);
      setTitle("");
      setBody("");
      setFieldErrors({});
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onAuthExpired();
      setServerError(reviewMutationErrorMessageVi(err));
    } finally {
      setSubmitting(false);
    }
  }

  function cancel() {
    setRating(0);
    setHoverRating(0);
    setTitle("");
    setBody("");
    setServerError("");
    setFieldErrors({});
    onCancel();
  }

  return (
    <form onSubmit={submit} noValidate className="mt-5 space-y-5">
      <fieldset aria-describedby={fieldErrors.rating ? `${baseId}-rating-error` : undefined}>
        <legend className="text-xs font-bold tracking-[0.04em] text-[#666666]">Điểm đánh giá</legend>
        <div className="mt-2 flex items-center gap-1" onMouseLeave={() => setHoverRating(0)}>
          {RATING_VALUES.map((value) => {
            const previewRating = hoverRating || rating;
            const filled = previewRating >= value;
            return (
              <label
                key={value}
                onMouseEnter={() => setHoverRating(value)}
                className="cursor-pointer rounded-full p-1 transition focus-within:ring-2 focus-within:ring-[#D01828] focus-within:ring-offset-2"
              >
                <input
                  ref={value === 1 ? firstRatingRef : undefined}
                  type="radio"
                  name={`${baseId}-rating`}
                  value={value}
                  checked={rating === value}
                  onChange={() => {
                    setRating(value);
                    clearFieldError("rating");
                  }}
                  aria-label={`${value} sao`}
                  aria-invalid={fieldErrors.rating ? true : undefined}
                  aria-describedby={fieldErrors.rating ? `${baseId}-rating-error` : undefined}
                  required
                  className="sr-only"
                />
                <Star
                  aria-hidden="true"
                  strokeWidth={1.8}
                  fill={filled ? "currentColor" : "none"}
                  className={`h-7 w-7 transition ${filled ? "text-[#F5A623]" : "text-[#B9B9B9] hover:text-[#F5A623]"}`}
                />
              </label>
            );
          })}
        </div>
        {fieldErrors.rating ? (
          <p id={`${baseId}-rating-error`} role="alert" className="mt-2 text-xs font-semibold text-red-700">
            {fieldErrors.rating}
          </p>
        ) : null}
      </fieldset>

      <div>
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={`${baseId}-title`} className="text-xs font-bold tracking-[0.04em] text-[#666666]">
            Tiêu đề <span className="font-semibold tracking-normal text-[#666666]">(tùy chọn)</span>
          </label>
          <span id={`${baseId}-title-count`} className="text-[11px] tabular-nums text-[#666666]">
            {title.length}/{REVIEW_TITLE_MAX_LENGTH}
          </span>
        </div>
        <input
          id={`${baseId}-title`}
          type="text"
          value={title}
          maxLength={REVIEW_TITLE_MAX_LENGTH}
          aria-describedby={`${baseId}-title-count`}
          onChange={(event) => setTitle(event.target.value)}
          className="mt-2 w-full rounded-2xl border border-black/10 bg-[#FAFAFA] px-4 py-3 text-sm transition focus:border-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
        />
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={`${baseId}-body`} className="text-xs font-bold tracking-[0.04em] text-[#666666]">
            Nội dung
          </label>
          <span id={`${baseId}-body-count`} className="text-[11px] tabular-nums text-[#666666]">
            {body.length}/{REVIEW_BODY_MAX_LENGTH}
          </span>
        </div>
        <textarea
          ref={bodyRef}
          id={`${baseId}-body`}
          value={body}
          maxLength={REVIEW_BODY_MAX_LENGTH}
          aria-describedby={`${baseId}-body-count${fieldErrors.body ? ` ${baseId}-body-error` : ""}`}
          aria-invalid={fieldErrors.body ? true : undefined}
          onChange={(event) => {
            setBody(event.target.value);
            if (event.target.value.trim()) clearFieldError("body");
          }}
          onBlur={(event) => {
            if (!event.currentTarget.value.trim()) {
              setFieldErrors((current) => ({ ...current, body: BODY_REQUIRED }));
            }
          }}
          rows={6}
          required
          className="mt-2 w-full resize-y rounded-2xl border border-black/10 bg-[#FAFAFA] px-4 py-3 text-sm leading-relaxed transition focus:border-[#D01828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
        />
        {fieldErrors.body ? (
          <p id={`${baseId}-body-error`} role="alert" className="mt-2 text-xs font-semibold text-red-700">
            {fieldErrors.body}
          </p>
        ) : null}
      </div>

      {serverError ? (
        <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold leading-relaxed text-red-700">
          {serverError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#D01828] px-6 py-3 text-xs font-bold tracking-[0.03em] text-white transition hover:bg-[#D91122] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
          {submitting ? "Đang gửi" : "Gửi đánh giá"}
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={submitting}
          className="rounded-full border border-black/15 px-6 py-3 text-xs font-bold tracking-[0.03em] transition hover:border-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D01828] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Hủy
        </button>
      </div>
    </form>
  );
}
