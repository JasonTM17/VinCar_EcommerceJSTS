import { Star } from "lucide-react";
import { formatRatingVi } from "./review-utils";

interface StarRatingProps {
  rating: number;
  label?: string;
  className?: string;
  starClassName?: string;
}

function StarRow({ filled, starClassName }: { filled: boolean; starClassName: string }) {
  return (
    <>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          aria-hidden="true"
          strokeWidth={1.8}
          fill={filled ? "currentColor" : "none"}
          className={starClassName}
        />
      ))}
    </>
  );
}

/** Exact fractional stars: the colored overlay is clipped by the rating percentage. */
export function StarRating({ rating, label, className = "", starClassName = "h-4 w-4" }: StarRatingProps) {
  const clamped = Math.max(0, Math.min(5, rating));
  const width = `${(clamped / 5) * 100}%`;

  return (
    <span
      role="img"
      aria-label={label ?? `${formatRatingVi(clamped)} trên 5 sao`}
      className={`relative inline-flex align-middle ${className}`}
    >
      <span className="flex text-[#D6D6D6]">
        <StarRow filled={false} starClassName={starClassName} />
      </span>
      <span aria-hidden="true" className="absolute left-0 top-0 overflow-hidden text-[#F5A623]" style={{ width }}>
        <span className="flex w-max">
          <StarRow filled starClassName={starClassName} />
        </span>
      </span>
    </span>
  );
}
