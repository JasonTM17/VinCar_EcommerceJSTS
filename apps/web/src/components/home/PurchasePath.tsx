"use client";
import {useFeatureFlag} from "@/lib/feature-flags";
import Link from "next/link";
import { PURCHASE_STEPS } from "@/lib/commerce";

export function PurchasePath() {
  const guided=useFeatureFlag("guidedFinder");
  return (
    <nav aria-label="Các bước mua xe" className="border-y border-black/[0.06] bg-white">
      <ol className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-4 py-4 sm:px-6 lg:px-10">
        {guided&&<li><Link href="/recommend" className="rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white">Tìm xe nhanh</Link></li>}
        {PURCHASE_STEPS.map((step, index) => (
          <li key={step.href} className="flex items-center gap-2">
            <Link href={step.href} className="rounded-full border border-black/10 px-3 py-1.5 text-xs font-semibold text-[#111111] hover:border-[#D01828] hover:text-[#D01828]">
              <span className="mr-1 tabular-nums text-[#D01828]">{index + 1}</span>
              {step.label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
