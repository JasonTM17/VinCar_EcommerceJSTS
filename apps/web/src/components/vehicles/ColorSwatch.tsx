"use client";

import { Check } from "lucide-react";
import { getDisplayColorName } from "@/lib/car-assets";
import { swatchInk } from "@/lib/color-stage";
import { formatVND } from "@/lib/formatters";

export type ColorSwatchProps = {
  variant: "dot" | "row";
  hex: string;
  name: string;
  surchargeVnd: string;
  selected: boolean;
  onSelect: () => void;
  ariaLabel?: string;
};

/**
 * The one shared exterior-color swatch across every entry point (detail,
 * configurator, on-road, compare). `dot` is the 44px round picker; `row` is
 * the chip + name + surcharge pill. The display name is always normalized
 * through `getDisplayColorName` so the legacy "VinFast" brand never leaks.
 */
export function ColorSwatch({ variant, hex, name, surchargeVnd, selected, onSelect, ariaLabel }: ColorSwatchProps) {
  const displayName = getDisplayColorName(name);
  const label = ariaLabel ?? displayName;

  if (variant === "row") {
    return (
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onClick={onSelect}
        className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 ${
          selected
            ? "border-[#0066CC] bg-blue-50/60 text-slate-950 font-bold"
            : "border-slate-200 text-slate-700 hover:bg-slate-50"
        }`}
      >
        <span className="h-3.5 w-3.5 rounded-full border border-slate-300" style={{ backgroundColor: hex }} />
        <span>{displayName}</span>
        {surchargeVnd !== "0" && <span className="text-slate-400 font-normal">+{formatVND(surchargeVnd)}</span>}
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex h-11 w-11 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF1B2D] focus-visible:ring-offset-2 ${
        selected
          ? "scale-110 ring-2 ring-[#FF1B2D] ring-offset-4 ring-offset-[#F2F2F2]"
          : "ring-1 ring-black/15 hover:scale-105"
      }`}
      style={{ backgroundColor: hex }}
    >
      {selected ? <Check className="h-4 w-4" style={{ color: swatchInk(hex) }} /> : null}
    </button>
  );
}
