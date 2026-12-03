import Link from "next/link";
import { PURCHASE_STEPS } from "@/lib/commerce";

export function PurchasePath() {
  return (
    <nav aria-label="Các bước mua xe" className="border-y border-black/[0.06] bg-white">
      <ol className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-4 py-4 sm:px-6 lg:px-10">
        {PURCHASE_STEPS.map((step, index) => (
          <li key={step.href} className="flex items-center gap-2">
            <Link href={step.href} className="rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#111111] hover:border-[#FF1B2D] hover:text-[#FF1B2D]">
              <span className="mr-1 tabular-nums text-[#FF1B2D]">{index + 1}</span>
              {step.label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
