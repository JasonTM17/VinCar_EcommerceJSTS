import type { ReviewAggregate } from "./review-types";
import { formatRatingVi } from "./review-utils";
import { StarRating } from "./StarRating";

const STAR_ROWS = [5, 4, 3, 2, 1] as const;

export function ReviewSummary({ aggregate }: { aggregate: ReviewAggregate }) {
  return (
    <div className="rounded-[24px] bg-white p-6 shadow-[0_18px_48px_-22px_rgba(0,0,0,0.08)] sm:p-7">
      <div className="flex items-end gap-2">
        <p className="text-5xl font-extrabold tabular-nums leading-none tracking-[-0.04em] text-[#111111]">
          {aggregate.count > 0 ? formatRatingVi(aggregate.averageRating) : "—"}
        </p>
        <span className="pb-1 text-sm font-semibold text-[#666666]">/5</span>
      </div>
      <StarRating rating={aggregate.averageRating} className="mt-3" starClassName="h-5 w-5" />
      <p className="mt-2 text-sm font-semibold text-[#666666]">
        {aggregate.count.toLocaleString("vi-VN")} đánh giá
      </p>

      <div className="mt-7 space-y-3">
        {STAR_ROWS.map((stars) => {
          const key = String(stars) as keyof ReviewAggregate["distribution"];
          const count = aggregate.distribution[key] ?? 0;
          const percent = aggregate.count > 0 ? (count / aggregate.count) * 100 : 0;
          return (
            <div key={stars} className="grid grid-cols-[3rem_1fr_2rem] items-center gap-3 text-xs">
              <span className="font-bold text-[#111111]">{stars} sao</span>
              <div
                role="progressbar"
                aria-label={`${count} đánh giá ${stars} sao`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percent)}
                className="h-2 overflow-hidden rounded-full bg-black/[0.07]"
              >
                <div className="h-full rounded-full bg-[#F5A623]" style={{ width: `${percent}%` }} />
              </div>
              <span className="text-right font-semibold tabular-nums text-[#666666]">{count}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
