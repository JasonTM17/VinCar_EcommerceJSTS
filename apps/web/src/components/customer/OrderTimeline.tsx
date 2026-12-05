import { CarFront, Check, CreditCard, FileCheck, HandCoins, KeyRound, Loader2, XCircle } from "lucide-react";
import { formatVND } from "@/lib/formatters";

/**
 * Customer-facing order-tracking timeline for the /me orders tab.
 *
 * DATA REALITY (verified against apps/api — read before changing):
 * GET /orders returns, per order: `status`, `createdAt`, the full `dealer`
 * row (name/address/phone), `payments[]` (id/status/amountVnd), `refunds[]`
 * and `quote`. The Order model has NO `updatedAt` and there is NO status
 * history table, so per-transition timestamps do not exist in this payload.
 * The timeline therefore renders dates only where they are honestly known:
 * `createdAt` on the first step (order creation) and nothing elsewhere —
 * never invented dates.
 *
 * STATUS → STEP MAPPING (the real order status machine):
 * The backend order lifecycle is strictly linear
 *   PENDING_DEPOSIT ──(deposit payment succeeds)──▶ DEPOSIT_PAID
 *                 ──(staff allocates a vehicle unit / VIN)──▶ ALLOCATED
 *                 ──(handover completed)──▶ DELIVERED
 * with CANCELLED reachable from any pre-DELIVERED state (customer cancel,
 * staff cancel, or the unpaid-hold sweeper). Note: HELD / IN_STOCK /
 * CONVERTED are InventoryReservation/VehicleUnit states, NOT order statuses,
 * and are not exposed in the customer payload — so no finer step granularity
 * than the four statuses below can be rendered honestly.
 *
 *   Step 1 "Đặt cọc"      — current while PENDING_DEPOSIT (the customer still
 *                           owes the deposit; this is the only step that
 *                           requires customer action, hence the amber
 *                           attention treatment + payment CTA). Completed
 *                           once the deposit is paid (DEPOSIT_PAID and beyond).
 *   Step 2 "Xác nhận đơn" — current while DEPOSIT_PAID: payment is in and the
 *                           order is being confirmed/processed towards
 *                           allocation. Completed once ALLOCATED.
 *   Step 3 "Chuẩn bị xe"  — current while ALLOCATED: a unit/VIN is assigned
 *                           and the car is being prepared for handover.
 *                           Completed once DELIVERED.
 *   Step 4 "Bàn giao xe"  — completes at DELIVERED (terminal success).
 *   CANCELLED             — terminal branch: no fake progress is shown, just
 *                           the honest cancelled panel (red) with refund state.
 *   Unknown future status — the machine is linear, so any non-CANCELLED
 *                           status is at least past creation: step 1 renders
 *                           completed, nothing further is claimed, and a
 *                           neutral note replaces guesses.
 */

export interface OrderTimelineRefund {
  amountVnd: string;
  status: string;
}

export interface OrderTimelineProps {
  status: string;
  /** ISO date of order creation — the only honest timestamp in the payload. */
  createdAt: string;
  depositVnd?: string;
  /** Id of the still-CREATED deposit payment, when one exists. */
  depositPaymentId?: string | null;
  paying?: boolean;
  payError?: string | null;
  onPayDeposit?: () => void;
  refunds?: OrderTimelineRefund[];
}

type StepState = "completed" | "current" | "upcoming";

interface TimelineStep {
  key: string;
  label: string;
  caption: string | null;
  state: StepState;
  /** "action" marks the one step that requires the customer to act (amber). */
  tone: "action" | "normal";
  icon: typeof HandCoins;
}

const STEP_ICONS = {
  deposit: HandCoins,
  confirm: FileCheck,
  prepare: CarFront,
  deliver: KeyRound,
} as const;

/**
 * Ranks the real backend statuses along the linear machine. CANCELLED is a
 * branch (not a rank) and unknown statuses rank 0 — handled upstream.
 */
function statusRank(status: string): number {
  switch (status) {
    case "PENDING_DEPOSIT":
      return 1;
    case "DEPOSIT_PAID":
      return 2;
    case "ALLOCATED":
      return 3;
    case "DELIVERED":
      return 4;
    default:
      return 0;
  }
}

function buildSteps(status: string, createdAt: string): TimelineStep[] {
  const rank = statusRank(status);
  const createdDate = new Date(createdAt);
  const createdLabel = Number.isNaN(createdDate.getTime()) ? null : createdDate.toLocaleDateString("vi-VN");

  const defs: Array<{ key: keyof typeof STEP_ICONS; label: string }> = [
    { key: "deposit", label: "Đặt cọc" },
    { key: "confirm", label: "Xác nhận đơn" },
    { key: "prepare", label: "Chuẩn bị xe" },
    { key: "deliver", label: "Bàn giao xe" },
  ];

  return defs.map((def, index) => {
    const stepNumber = index + 1;
    let state: StepState;
    if (rank === 0) {
      // Unknown future status: claim nothing beyond the fact of creation.
      state = stepNumber === 1 ? "completed" : "upcoming";
    } else if (rank === 4) {
      // DELIVERED is terminal success: the whole journey is complete.
      state = "completed";
    } else if (stepNumber < rank) {
      state = "completed";
    } else if (stepNumber === rank) {
      state = "current";
    } else {
      state = "upcoming";
    }

    let caption: string | null = null;
    if (stepNumber === 1 && createdLabel) {
      caption = createdLabel;
    }
    if (state === "current") {
      caption = status === "PENDING_DEPOSIT" ? "Chờ thanh toán cọc" : "Đang xử lý";
    }

    return {
      key: def.key,
      label: def.label,
      caption,
      state,
      tone: status === "PENDING_DEPOSIT" && stepNumber === 1 ? "action" : "normal",
      icon: STEP_ICONS[def.key],
    };
  });
}

function circleClasses(step: TimelineStep): string {
  if (step.state === "completed") {
    return "bg-[#0066CC] text-white shadow-sm";
  }
  if (step.state === "current") {
    return step.tone === "action" ? "bg-amber-500 text-white shadow-sm" : "bg-[#0066CC] text-white shadow-sm";
  }
  return "bg-slate-100 text-slate-400 border border-slate-200";
}

function labelClasses(step: TimelineStep): string {
  if (step.state === "completed") return "text-slate-800 font-bold";
  if (step.state === "current") {
    return step.tone === "action" ? "text-amber-700 font-extrabold" : "text-[#0066CC] font-extrabold";
  }
  return "text-slate-400 font-medium";
}

/** Connector segments fill only up to real progress — never beyond. */
function connectorFilled(step: TimelineStep): boolean {
  return step.state === "completed";
}

function StepBadge({ step }: { step: TimelineStep }) {
  const Icon = step.icon;
  return (
    <span className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${circleClasses(step)}`}>
      {step.state === "current" && (
        <span
          aria-hidden
          className={`absolute inset-0 rounded-full motion-safe:animate-ping ${step.tone === "action" ? "bg-amber-400/50" : "bg-[#0066CC]/40"}`}
        />
      )}
      {step.state === "completed" ? <Check className="relative h-3.5 w-3.5" strokeWidth={3} /> : <Icon className="relative h-3.5 w-3.5" />}
    </span>
  );
}

function StepCaption({ step }: { step: TimelineStep }) {
  if (!step.caption) return null;
  const tone =
    step.state === "current"
      ? step.tone === "action"
        ? "text-amber-700 font-semibold"
        : "text-[#0066CC] font-semibold"
      : "text-slate-400";
  return <span className={`mt-0.5 block text-[10px] leading-tight ${tone}`}>{step.caption}</span>;
}

export function OrderTimeline({
  status,
  createdAt,
  depositVnd,
  depositPaymentId,
  paying = false,
  payError = null,
  onPayDeposit,
  refunds = [],
}: OrderTimelineProps) {
  if (status === "CANCELLED") {
    const refund = refunds[0];
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4">
        <XCircle className="h-5 w-5 shrink-0 text-red-500" />
        <div className="space-y-0.5">
          <p className="text-xs font-bold text-red-700">Đơn hàng đã được hủy</p>
          <p className="text-[11px] leading-relaxed text-red-600">
            {refund
              ? refund.status === "PROCESSED"
                ? `Khoản cọc ${formatVND(refund.amountVnd)} đã được hoàn.`
                : `Yêu cầu hoàn cọc ${formatVND(refund.amountVnd)} đang được xử lý.`
              : "Không có khoản tiền cọc cần hoàn."}
          </p>
        </div>
      </div>
    );
  }

  const steps = buildSteps(status, createdAt);
  const awaitingDeposit = status === "PENDING_DEPOSIT";
  const unknownStatus = statusRank(status) === 0;

  return (
    <div>
      {/* Horizontal stepper from 480px up; vertical steps on tiny screens so
          Vietnamese labels never cramp at 360px. */}
      <ol className="hidden items-start min-[480px]:flex">
        {steps.map((step, index) => (
          <li
            key={step.key}
            aria-current={step.state === "current" ? "step" : undefined}
            className="relative flex flex-1 flex-col items-center text-center"
          >
            {index < steps.length - 1 && (
              <span
                aria-hidden
                className={`absolute left-1/2 top-[13px] h-0.5 w-full ${connectorFilled(step) ? "bg-[#0066CC]" : "bg-slate-200"}`}
              />
            )}
            <StepBadge step={step} />
            <span className={`mt-1.5 text-[11px] leading-tight ${labelClasses(step)}`}>{step.label}</span>
            <StepCaption step={step} />
          </li>
        ))}
      </ol>

      <ol className="min-[480px]:hidden">
        {steps.map((step, index) => (
          <li
            key={step.key}
            aria-current={step.state === "current" ? "step" : undefined}
            className={`relative flex items-start gap-3 ${index < steps.length - 1 ? "pb-5" : ""}`}
          >
            {index < steps.length - 1 && (
              <span
                aria-hidden
                className={`absolute bottom-0 left-[13px] top-7 w-0.5 ${connectorFilled(step) ? "bg-[#0066CC]" : "bg-slate-200"}`}
              />
            )}
            <StepBadge step={step} />
            <div className="pt-0.5">
              <span className={`text-xs leading-tight ${labelClasses(step)}`}>{step.label}</span>
              <StepCaption step={step} />
            </div>
          </li>
        ))}
      </ol>

      {unknownStatus && (
        <p className="mt-3 text-[11px] text-slate-500">Trạng thái mới của đơn hàng đang được cập nhật.</p>
      )}

      {awaitingDeposit && (
        <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-amber-800">
                Tiền cọc cần thanh toán: {depositVnd ? formatVND(depositVnd) : "—"}
              </p>
              <p className="text-[11px] text-amber-700">Hoàn tất thanh toán để xác nhận đơn hàng và giữ xe.</p>
            </div>
            {depositPaymentId && onPayDeposit ? (
              <button
                type="button"
                onClick={onPayDeposit}
                disabled={paying}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] disabled:opacity-60 cursor-pointer"
              >
                {paying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />}
                <span>{paying ? "Đang thanh toán..." : "Thanh toán cọc ngay"}</span>
              </button>
            ) : (
              <p className="text-[11px] font-semibold text-amber-800">Vui lòng liên hệ showroom để được hỗ trợ thanh toán.</p>
            )}
          </div>
          {payError && <p className="mt-2 text-[11px] font-semibold text-red-600">{payError}</p>}
        </div>
      )}
    </div>
  );
}
