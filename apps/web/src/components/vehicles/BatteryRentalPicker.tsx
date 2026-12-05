"use client";

import { useEffect, useId, useState } from "react";
import { BatteryCharging } from "lucide-react";
import { apiFetch, type BatteryMode, type BatteryRentalPlan } from "@/lib/api";
import { formatVND } from "@/lib/formatters";

export type BatteryRentalSelection = {
  mode: BatteryMode;
  planId: string;
};

export type BatteryRentalSelectionHandler = (
  selection: BatteryRentalSelection,
  plan: BatteryRentalPlan | null,
) => void;

/**
 * Some catalog trims are already marketed and priced as battery-rental variants
 * ("Thuê pin" / "Tiêu chuẩn (Thuê pin)"). Their base price already excludes the
 * battery, so applying a rental-plan deduction again would double-count it.
 */
export function isRentalPricedTrimName(name: string | null | undefined): boolean {
  if (!name) return false;
  const folded = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("vi-VN");
  return folded.includes("thue pin");
}

/** Mirrors PricingService.resolveBatteryRental: clamp at zero and never deduct more than the vehicle price. */
export function batteryRentalDeductionVnd(plan: BatteryRentalPlan, vehicleBeforeDeduction: bigint): bigint {
  let batteryValue: bigint;
  try {
    batteryValue = BigInt(plan.batteryValueVnd);
  } catch {
    return 0n;
  }
  if (batteryValue < 0n || vehicleBeforeDeduction <= 0n) return 0n;
  return batteryValue > vehicleBeforeDeduction ? vehicleBeforeDeduction : batteryValue;
}

/** Picks the informational range tier that fits the selected trim; the backend remains the pricing authority. */
export function preferredBatteryRentalPlan(
  plans: readonly BatteryRentalPlan[],
  rangeKm?: number | null,
): BatteryRentalPlan | null {
  if (plans.length === 0) return null;
  if (typeof rangeKm === "number" && Number.isFinite(rangeKm)) {
    const fit = plans.find(
      (plan) =>
        (plan.minRangeKm === null || rangeKm >= plan.minRangeKm) &&
        (plan.maxRangeKm === null || rangeKm <= plan.maxRangeKm),
    );
    if (fit) return fit;
  }
  return plans[0];
}

function moneyString(value: unknown): string | null {
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return value.trim();
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
}

function nullableRange(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

/** Validates the public plan payload before money or ids are allowed anywhere near pricing UI. */
function normalizePlan(value: unknown): BatteryRentalPlan | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.status === "string" && row.status !== "ACTIVE") return null;
  const monthlyFeeVnd = moneyString(row.monthlyFeeVnd);
  const batteryValueVnd = moneyString(row.batteryValueVnd);
  if (
    typeof row.id !== "string" ||
    typeof row.code !== "string" ||
    typeof row.name !== "string" ||
    monthlyFeeVnd === null ||
    batteryValueVnd === null
  ) {
    return null;
  }
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    monthlyFeeVnd,
    batteryValueVnd,
    minRangeKm: nullableRange(row.minRangeKm),
    maxRangeKm: nullableRange(row.maxRangeKm),
    status: typeof row.status === "string" ? row.status : undefined,
  };
}

/**
 * Validates the raw `/battery-rental/plans` payload into clean plan objects.
 * Shared by the picker's own fetch and by pages (configurator) that need the
 * plan list themselves — e.g. to restore a shared `?plan=` link selection.
 */
export function normalizeBatteryRentalPlans(payload: unknown): BatteryRentalPlan[] {
  if (!Array.isArray(payload)) return [];
  return payload.map(normalizePlan).filter((plan): plan is BatteryRentalPlan => plan !== null);
}

type BatteryRentalPickerProps = {
  trimName?: string | null;
  trimRangeKm?: number | null;
  value: BatteryRentalSelection;
  onSelectionChange: BatteryRentalSelectionHandler;
  /**
   * Controlled plan list. When omitted the picker fetches `/battery-rental/plans`
   * itself (legacy behavior). When provided, the picker never fetches: `null`
   * renders the loading skeleton, an array is the resolved list (empty or
   * errored both hide the picker, fail-closed as before).
   */
  plans?: BatteryRentalPlan[] | null;
};

export function BatteryRentalPicker({
  trimName,
  trimRangeKm,
  value,
  onSelectionChange,
  plans: controlledPlans,
}: BatteryRentalPickerProps) {
  const groupId = useId();
  const controlled = controlledPlans !== undefined;
  const [fetchedPlans, setFetchedPlans] = useState<BatteryRentalPlan[]>([]);
  const [fetchStatus, setFetchStatus] = useState<"loading" | "ready" | "empty" | "error">("loading");

  useEffect(() => {
    if (controlled) return;
    const controller = new AbortController();
    apiFetch<unknown>("/battery-rental/plans", { signal: controller.signal, timeoutMs: 8000 })
      .then((payload) => {
        if (controller.signal.aborted) return;
        const validPlans = normalizeBatteryRentalPlans(payload);
        setFetchedPlans(validPlans);
        setFetchStatus(validPlans.length > 0 ? "ready" : "empty");
      })
      .catch(() => {
        if (!controller.signal.aborted) setFetchStatus("error");
      });
    return () => controller.abort();
  }, [controlled]);

  const plans = controlled ? (controlledPlans ?? []) : fetchedPlans;
  const status: "loading" | "ready" | "empty" | "error" = controlled
    ? controlledPlans === null
      ? "loading"
      : controlledPlans.length > 0
        ? "ready"
        : "empty"
    : fetchStatus;

  // Rental-marketed trims already have the battery value removed from their
  // catalog price. Hiding this picker is the deliberate no-double-count rule.
  if (isRentalPricedTrimName(trimName)) return null;

  if (status === "loading") {
    return (
      <div aria-hidden="true" className="rounded-[20px] border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
        <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="h-[72px] animate-pulse rounded-[18px] bg-slate-100" />
          <div className="h-[72px] animate-pulse rounded-[18px] bg-slate-100" />
        </div>
      </div>
    );
  }

  // Fail closed by design: an unavailable or empty public plan list removes the
  // rental choice entirely and leaves the normal purchase path untouched.
  if (status !== "ready" || plans.length === 0) return null;

  const preferredPlan = preferredBatteryRentalPlan(plans, trimRangeKm);

  const emitSelection = (selection: BatteryRentalSelection) => {
    onSelectionChange(selection, plans.find((plan) => plan.id === selection.planId) ?? null);
  };

  const selectPurchase = () => {
    onSelectionChange({ mode: "PURCHASE", planId: "" }, null);
  };

  const selectRental = () => {
    const plan = plans.find((item) => item.id === value.planId) ?? preferredPlan;
    if (!plan) return;
    emitSelection({ mode: "RENTAL", planId: plan.id });
  };

  const selectPlan = (plan: BatteryRentalPlan) => {
    emitSelection({ mode: "RENTAL", planId: plan.id });
  };

  const modeCardClass = (active: boolean) =>
    `flex min-h-[76px] cursor-pointer items-start gap-3 rounded-[18px] border p-4 transition-all focus-within:ring-2 focus-within:ring-[#0066CC] focus-within:ring-offset-2 ${
      active
        ? "border-[#0066CC] bg-white shadow-[0_10px_24px_-16px_rgba(0,102,204,0.35)] ring-1 ring-[#0066CC]"
        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
    }`;

  return (
    <fieldset className="space-y-3 rounded-[20px] border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
      <legend className="flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-950">
        <BatteryCharging aria-hidden="true" className="h-4 w-4 text-[#0066CC]" />
        Hình thức pin
      </legend>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <label className={modeCardClass(value.mode === "PURCHASE")}>
          <input
            type="radio"
            name={`${groupId}-battery-mode`}
            checked={value.mode === "PURCHASE"}
            onChange={selectPurchase}
            className="mt-1 h-4 w-4 shrink-0 accent-[#0066CC]"
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-950">Mua đứt pin</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-500">Sở hữu pin cùng xe</span>
          </span>
        </label>

        <label className={modeCardClass(value.mode === "RENTAL")}>
          <input
            type="radio"
            name={`${groupId}-battery-mode`}
            checked={value.mode === "RENTAL"}
            onChange={selectRental}
            className="mt-1 h-4 w-4 shrink-0 accent-[#0066CC]"
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-950">Thuê pin hàng tháng</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-500">Giảm giá xe khi nhận</span>
          </span>
        </label>
      </div>

      {value.mode === "RENTAL" && (
        <div className="space-y-2.5 border-t border-slate-200 pt-3">
          {plans.map((plan) => {
            const selected = value.planId === plan.id;
            const recommended = preferredPlan?.id === plan.id;
            return (
              <label
                key={plan.id}
                className={`flex cursor-pointer items-start gap-3 rounded-[18px] border p-4 transition-all focus-within:ring-2 focus-within:ring-[#0066CC] focus-within:ring-offset-2 ${
                  selected
                    ? "border-[#0066CC] bg-blue-50/60 shadow-[0_10px_24px_-16px_rgba(0,102,204,0.35)]"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name={`${groupId}-battery-plan`}
                  checked={selected}
                  onChange={() => selectPlan(plan)}
                  className="mt-1 h-4 w-4 shrink-0 accent-[#0066CC]"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-slate-950">{plan.name}</span>
                    {recommended && (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#0066CC]">
                        Gợi ý
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-sm font-extrabold tabular-nums text-[#0066CC]">
                    {formatVND(plan.monthlyFeeVnd)}/tháng
                  </span>
                  <span className="mt-1 block text-xs font-semibold leading-relaxed text-emerald-700">
                    Tiết kiệm {formatVND(plan.batteryValueVnd)} khi nhận xe
                  </span>
                </span>
              </label>
            );
          })}
          <p className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-xs leading-relaxed text-slate-600">
            Phí thuê pin thanh toán hàng tháng, không tính trong giá xe.
          </p>
        </div>
      )}
    </fieldset>
  );
}
