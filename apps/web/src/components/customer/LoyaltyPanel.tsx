"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import Link from "next/link";
import { Award, CheckCircle2, Copy, Crown, Gift, Loader2, Sparkles, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatVND } from "@/lib/formatters";

export type LoyaltyTier = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

export interface LoyaltyNextTier {
  tier: LoyaltyTier;
  tierLabel: string;
  requiredPoints: number;
  remainingPoints: number;
}

export type LoyaltyRedemptionStatus = "AVAILABLE" | "USED" | "EXPIRED";

export interface LoyaltyReward {
  key: string;
  label: string;
  description: string;
  pointsCost: number;
  discountVnd: string;
  expiresInDays: number;
  canRedeem: boolean;
}

export interface LoyaltyRedemption {
  id: string;
  rewardKey: string;
  rewardLabel: string;
  pointsCost: number;
  discountVnd: string;
  couponCode: string | null;
  expiresAt: string | null;
  status: LoyaltyRedemptionStatus;
  createdAt: string;
}

export interface LoyaltyRedeemResponse {
  redemption: LoyaltyRedemption;
  loyalty: CustomerLoyalty;
}

export interface CustomerLoyalty {
  tier: LoyaltyTier;
  tierLabel: string;
  points: number;
  lifetimePoints?: number;
  redeemedPoints?: number;
  nextTier: LoyaltyNextTier | null;
  spendVnd: string;
  stats: {
    orders: number;
    reviews: number;
    referrals: number;
    referralRewardsVnd: string;
  };
  benefits: string[];
  referralCode: string | null;
  rewards?: LoyaltyReward[] | null;
  redemptions?: LoyaltyRedemption[] | null;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

const TIER_LABEL_FALLBACK: Record<string, string> = {
  BRONZE: "Đồng",
  SILVER: "Bạc",
  GOLD: "Vàng",
  PLATINUM: "Bạch kim",
};

const TIER_BADGE_CLASS: Record<string, string> = {
  BRONZE: "bg-orange-50 text-orange-800 border-orange-200",
  SILVER: "bg-slate-100 text-slate-700 border-slate-300",
  GOLD: "bg-amber-50 text-amber-800 border-amber-200",
  PLATINUM: "bg-indigo-50 text-indigo-700 border-indigo-200",
};

const DEFAULT_BADGE_CLASS = "bg-slate-100 text-slate-600 border-slate-200";

const REDEMPTION_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  AVAILABLE: {
    label: "Có thể dùng",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  USED: {
    label: "Đã sử dụng",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
  },
  EXPIRED: {
    label: "Hết hạn",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
};

/** Focusable targets used for the dialog Tab loop; disabled controls are skipped. */
const DIALOG_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** A connected trigger can only take focus back when it is not disabled (native or aria). */
function isFocusableTrigger(element: HTMLElement | null): boolean {
  if (!element || !element.isConnected) return false;
  if (element.hasAttribute("disabled")) return false;
  if (element.getAttribute("aria-disabled") === "true") return false;
  return true;
}

function tierLabelOf(tier: string, label?: string | null): string {
  const trimmed = (label ?? "").trim();
  if (trimmed) return trimmed;
  return TIER_LABEL_FALLBACK[tier] ?? tier;
}

function tierBadgeClass(tier: string): string {
  return TIER_BADGE_CLASS[tier] ?? DEFAULT_BADGE_CLASS;
}

function safeCount(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
}

/** Formats an ISO timestamp as a vi-VN date; empty string for missing/invalid values. */
function formatDateVi(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("vi-VN");
}

/** Progress share (0..100) toward the next tier, clamped for defensive rendering. */
export function loyaltyProgressPercent(points: number, requiredPoints: number): number {
  if (!Number.isFinite(points) || !Number.isFinite(requiredPoints) || requiredPoints <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((points / requiredPoints) * 100)));
}

interface RedeemConfirmDialogProps {
  reward: LoyaltyReward;
  availablePoints: number;
  busy: boolean;
  error: string;
  successFocusRef: RefObject<HTMLDivElement | null>;
  sectionFocusRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Accessible confirmation dialog for spending loyalty points on a voucher.
 * Mirrors the /me ConfirmDialog behaviour: real dialog semantics, Escape and
 * backdrop close while idle, focus into the safe action on open, document-level
 * Tab trap while open, and focus restoration to the success card or a focusable
 * fallback on close (never a disabled reward trigger).
 */
function RedeemConfirmDialog({
  reward,
  availablePoints,
  busy,
  error,
  successFocusRef,
  sectionFocusRef,
  onClose,
  onConfirm,
}: RedeemConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const errorRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initial = panelRef.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panelRef.current;
    initial?.focus();
    return () => {
      const trigger = triggerRef.current;
      const successTarget = successFocusRef?.current;
      if (successTarget && successTarget.isConnected) {
        successTarget.focus();
        return;
      }
      if (trigger && isFocusableTrigger(trigger)) {
        trigger.focus();
        return;
      }
      const sectionTarget = sectionFocusRef?.current;
      if (sectionTarget && sectionTarget.isConnected) {
        sectionTarget.focus();
        return;
      }
      if (trigger && trigger.isConnected) trigger.focus();
    };
  }, [successFocusRef, sectionFocusRef]);

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [busy, onClose]);

  useEffect(() => {
    function onTabTrap(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE_SELECTOR)).filter(
        (node) => node.offsetParent !== null || node === document.activeElement,
      );
      if (focusables.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active) || active === panel) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && (active === first || active === errorRef.current)) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onTabTrap);
    return () => document.removeEventListener("keydown", onTabTrap);
  }, []);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const rewardCost = safeCount(reward.pointsCost);
  const remainingAfter = Math.max(0, availablePoints - rewardCost);
  const expiresInDays = safeCount(reward.expiresInDays);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        aria-busy={busy}
        tabIndex={-1}
        className="relative z-10 w-full max-w-md space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <button
          type="button"
          aria-disabled={busy}
          aria-label="Đóng hộp thoại đổi voucher"
          onClick={() => {
            if (busy) return;
            onClose();
          }}
          className={`absolute right-4 top-4 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 ${
            busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"
          } ${FOCUS_RING}`}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex items-start gap-3 pr-10">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <Gift className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-extrabold text-slate-900">
              Xác nhận đổi voucher
            </h2>
            <p id={descriptionId} className="mt-1 break-words text-xs text-slate-600">
              Đổi <strong className="text-slate-900">{reward.label}</strong> trị giá {formatVND(reward.discountVnd)}.
            </p>
          </div>
        </div>

        <dl className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50 p-4 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Điểm cần dùng</dt>
            <dd className="font-bold tabular-nums text-slate-900">{rewardCost.toLocaleString("vi-VN")} điểm</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Điểm khả dụng</dt>
            <dd className="font-bold tabular-nums text-slate-900">
              {availablePoints.toLocaleString("vi-VN")} điểm
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500">Điểm còn lại sau khi đổi</dt>
            <dd className="font-bold tabular-nums text-slate-900">
              {remainingAfter.toLocaleString("vi-VN")} điểm
            </dd>
          </div>
        </dl>

        <p className="text-[11px] leading-relaxed text-slate-500">
          Voucher dùng một lần, gắn với tài khoản này và có hạn sử dụng
          {expiresInDays > 0 ? ` ${expiresInDays.toLocaleString("vi-VN")} ngày kể từ khi đổi.` : "."}
        </p>

        {error ? (
          <p
            ref={errorRef}
            role="alert"
            tabIndex={-1}
            className={`rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 ${FOCUS_RING}`}
          >
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            data-autofocus
            aria-disabled={busy}
            onClick={() => {
              if (busy) return;
              onClose();
            }}
            className={`inline-flex min-h-11 items-center justify-center rounded-full border border-slate-300 px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 ${
              busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"
            } ${FOCUS_RING}`}
          >
            Hủy
          </button>
          <button
            type="button"
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => {
              if (busy) return;
              onConfirm();
            }}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-slate-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] ${
              busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"
            } ${FOCUS_RING}`}
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            {busy ? "Đang đổi..." : "Xác nhận đổi"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Customer loyalty summary backed by GET /me/loyalty.
 *
 * Deliberately self-contained: it never blocks or blanks /me while loading or
 * when the endpoint fails. It waits for a token, renders a skeleton while
 * fetching, and surfaces a compact retry card on error instead of showing an
 * empty "no data" state.
 */
export function LoyaltyPanel({ token }: { token: string | null }) {
  const [loyalty, setLoyalty] = useState<CustomerLoyalty | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedReward, setSelectedReward] = useState<LoyaltyReward | null>(null);
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemError, setRedeemError] = useState("");
  const [redeemSuccess, setRedeemSuccess] = useState<{
    label: string;
    couponCode: string | null;
    expiresAt: string | null;
  } | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; ok: boolean } | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const mountedRef = useRef(true);
  const redeemGenerationRef = useRef(0);
  const successFocusRef = useRef<HTMLDivElement | null>(null);
  const redemptionsSectionRef = useRef<HTMLDivElement | null>(null);

  const retry = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      redeemGenerationRef.current += 1;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    tokenRef.current = token;
    redeemGenerationRef.current += 1;
    setSelectedReward(null);
    setRedeemBusy(false);
    setRedeemError("");
    setRedeemSuccess(null);
    setCopyFeedback(null);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, [token]);

  useEffect(() => {
    redeemGenerationRef.current += 1;
    setSelectedReward(null);
    setRedeemBusy(false);
    setRedeemError("");
    if (!token) {
      setLoyalty(null);
      setLoading(false);
      setError("");
      setRedeemSuccess(null);
      setCopyFeedback(null);
      return;
    }
    let live = true;
    setLoading(true);
    setError("");
    apiFetch<CustomerLoyalty>("/me/loyalty", { token })
      .then((res) => {
        if (!live) return;
        if (!res || typeof res !== "object") {
          setLoyalty(null);
          setError("Phản hồi dữ liệu thành viên không hợp lệ.");
          return;
        }
        setLoyalty(res);
      })
      .catch((err) => {
        if (!live) return;
        setLoyalty(null);
        setError(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, reloadKey]);

  function openRedeemDialog(reward: LoyaltyReward) {
    setRedeemError("");
    setRedeemSuccess(null);
    setSelectedReward(reward);
  }

  async function confirmRedeem() {
    if (!token || !selectedReward || redeemBusy) return;
    const target = selectedReward;
    const requestToken = token;
    const requestGeneration = ++redeemGenerationRef.current;
    const isCurrent = () =>
      mountedRef.current &&
      tokenRef.current === requestToken &&
      redeemGenerationRef.current === requestGeneration;
    setRedeemBusy(true);
    setRedeemError("");
    try {
      const res = await apiFetch<LoyaltyRedeemResponse>("/me/loyalty/redeem", {
        method: "POST",
        token: requestToken,
        body: JSON.stringify({ rewardKey: target.key }),
      });
      if (!isCurrent()) return;
      if (res && typeof res === "object" && res.loyalty && typeof res.loyalty === "object") {
        setLoyalty(res.loyalty);
      } else {
        setReloadKey((key) => key + 1);
      }
      const redemption = res && typeof res === "object" ? res.redemption : null;
      setRedeemSuccess({
        label:
          redemption && typeof redemption.rewardLabel === "string" && redemption.rewardLabel.trim()
            ? redemption.rewardLabel
            : target.label,
        couponCode:
          redemption && typeof redemption.couponCode === "string" && redemption.couponCode.trim()
            ? redemption.couponCode.trim()
            : null,
        expiresAt:
          redemption && typeof redemption.expiresAt === "string" && redemption.expiresAt.trim()
            ? redemption.expiresAt
            : null,
      });
      setSelectedReward(null);
      setRedeemError("");
    } catch (err) {
      if (!isCurrent()) return;
      setRedeemError(apiErrorMessageVi(err));
    } finally {
      if (isCurrent()) setRedeemBusy(false);
    }
  }

  async function copyCoupon(id: string, code: string) {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(code);
      setCopyFeedback({ id, ok: true });
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopyFeedback((current) => (current && current.id === id && current.ok ? null : current));
      }, 2000);
    } catch {
      setCopyFeedback({ id, ok: false });
    }
  }

  if (!token) return null;

  if (loading) {
    return (
      <section
        className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:rounded-3xl sm:p-8"
        aria-busy="true"
        aria-label="Đang tải hạng thành viên"
      >
        <div className="flex items-center gap-3 border-b border-slate-100 pb-5">
          <div className="h-11 w-11 shrink-0 rounded-2xl bg-slate-200" />
          <div className="space-y-2">
            <div className="h-4 w-44 rounded-lg bg-slate-200" />
            <div className="h-3 w-64 rounded-lg bg-slate-200" />
          </div>
        </div>
        <div className="mt-5 space-y-3">
          <div className="h-3 w-40 rounded-lg bg-slate-200" />
          <div className="h-2.5 w-full rounded-full bg-slate-200" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <div className="mb-2 h-3 w-20 rounded-lg bg-slate-200" />
                <div className="h-5 w-24 rounded-lg bg-slate-200" />
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-white p-5 shadow-sm"
      >
        <p className="text-xs font-semibold text-red-700">Không tải được thông tin hạng thành viên. {error}</p>
        <button
          type="button"
          onClick={retry}
          className={`inline-flex min-h-11 items-center justify-center rounded-full bg-slate-950 px-5 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer ${FOCUS_RING}`}
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!loyalty) return null;

  const points = safeCount(loyalty.points);
  const lifetimePoints = safeCount(loyalty.lifetimePoints ?? loyalty.points);
  const redeemedPoints = safeCount(loyalty.redeemedPoints);
  const stats = loyalty.stats ?? { orders: 0, reviews: 0, referrals: 0, referralRewardsVnd: "0" };
  const benefits = Array.isArray(loyalty.benefits)
    ? loyalty.benefits.filter((benefit): benefit is string => typeof benefit === "string" && benefit.trim().length > 0)
    : [];
  const tierLabel = tierLabelOf(loyalty.tier, loyalty.tierLabel);
  const badgeClass = tierBadgeClass(loyalty.tier);
  const nextTier = loyalty.nextTier;
  const requiredPoints = Math.max(0, safeCount(nextTier?.requiredPoints));
  const remainingPoints = Math.max(
    0,
    nextTier ? safeCount(nextTier.remainingPoints ?? Math.max(0, requiredPoints - lifetimePoints)) : 0,
  );
  const progressPercent = loyaltyProgressPercent(lifetimePoints, requiredPoints);
  const nextTierLabel = nextTier ? tierLabelOf(nextTier.tier, nextTier.tierLabel) : "";

  const rewards = Array.isArray(loyalty.rewards)
    ? loyalty.rewards.filter(
        (item): item is LoyaltyReward =>
          !!item &&
          typeof item === "object" &&
          typeof item.key === "string" &&
          typeof item.label === "string",
      )
    : null;
  const redemptions = Array.isArray(loyalty.redemptions)
    ? loyalty.redemptions
        .filter((item): item is LoyaltyRedemption => !!item && typeof item === "object" && typeof item.id === "string")
        .slice()
        .sort((a, b) => {
          const aTime = new Date(a.createdAt).getTime();
          const bTime = new Date(b.createdAt).getTime();
          return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
        })
    : null;

  const statTiles: Array<{ label: string; value: string; icon: ReactNode }> = [
    {
      label: "Chi tiêu tích lũy",
      value: formatVND(loyalty.spendVnd),
      icon: <Crown className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      label: "Đơn hàng",
      value: safeCount(stats.orders).toLocaleString("vi-VN"),
      icon: <Award className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      label: "Đánh giá",
      value: safeCount(stats.reviews).toLocaleString("vi-VN"),
      icon: <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      label: "Lượt giới thiệu",
      value: safeCount(stats.referrals).toLocaleString("vi-VN"),
      icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
    },
    {
      label: "Thưởng giới thiệu",
      value: formatVND(stats.referralRewardsVnd),
      icon: <Gift className="h-3.5 w-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <section
      aria-labelledby="loyalty-panel-title"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:rounded-3xl sm:p-8"
    >
      <div className="flex flex-col justify-between gap-5 border-b border-slate-100 pb-5 md:flex-row md:items-start">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            <Award className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="loyalty-panel-title" className="text-base font-black text-slate-900 sm:text-lg">
              Hạng thành viên Lạc Việt Club
            </h2>
            <p className="mt-1 text-[11px] text-slate-500">
              Điểm và đặc quyền được cập nhật theo hoạt động của tài khoản.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${badgeClass}`}
          >
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            {tierLabel}
          </span>
          <div className="rounded-2xl bg-[#0B0B0C] px-4 py-3 text-[#F5F3EE]">
            <span className="block text-[10px] font-semibold tracking-[0.16em] text-[#C9C5BD]">Điểm khả dụng</span>
            <strong className="mt-0.5 block text-xl tabular-nums">{points.toLocaleString("vi-VN")}</strong>
          </div>
        </div>
      </div>

      <div className="mt-5">
        {nextTier ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-700">Tiến độ lên hạng {nextTierLabel}</span>
              <span className="tabular-nums text-slate-500">
                {lifetimePoints.toLocaleString("vi-VN")} / {requiredPoints.toLocaleString("vi-VN")} điểm
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={`Tiến độ lên hạng ${nextTierLabel}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              aria-valuetext={`${lifetimePoints.toLocaleString("vi-VN")} / ${requiredPoints.toLocaleString("vi-VN")} điểm`}
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
            >
              <div
                className="h-full rounded-full bg-[#0066CC] transition-all"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              Còn {remainingPoints.toLocaleString("vi-VN")} điểm để đạt hạng {nextTierLabel}.
            </p>
          </div>
        ) : (
          <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800">
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
            Đã đạt hạng cao nhất
          </p>
        )}
        {lifetimePoints > 0 || redeemedPoints > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
            {lifetimePoints > 0 ? (
              <span>
                Tổng điểm tích lũy:{" "}
                <strong className="font-bold tabular-nums text-slate-700">
                  {lifetimePoints.toLocaleString("vi-VN")}
                </strong>
              </span>
            ) : null}
            {redeemedPoints > 0 ? (
              <span>
                Điểm đã dùng:{" "}
                <strong className="font-bold tabular-nums text-slate-700">
                  {redeemedPoints.toLocaleString("vi-VN")}
                </strong>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {statTiles.map((tile) => (
          <div key={tile.label} className="rounded-xl border border-slate-100 bg-slate-50 p-4">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {tile.icon}
              {tile.label}
            </p>
            <p className="mt-1.5 text-sm font-extrabold tabular-nums text-slate-900 sm:text-base">{tile.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 border-t border-slate-100 pt-5 lg:grid-cols-2">
        <div>
          <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Đặc quyền của bạn
          </h3>
          {benefits.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Đặc quyền sẽ được cập nhật theo hạng thành viên.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {benefits.map((benefit, index) => (
                <li key={`${benefit}-${index}`} className="flex items-start gap-2 text-xs text-slate-700">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {loyalty.referralCode ? (
          <div className="rounded-2xl border border-slate-200 bg-[#FAFAFA] p-4">
            <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <Gift className="h-4 w-4" aria-hidden="true" />
              Mã giới thiệu
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-bold text-[#0066CC]">
                {loyalty.referralCode}
              </code>
              <Link
                href="/me?tab=referral"
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-slate-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] ${FOCUS_RING}`}
              >
                Giới thiệu bạn bè
              </Link>
            </div>
          </div>
        ) : null}
      </div>

      {rewards ? (
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <Gift className="h-4 w-4" aria-hidden="true" />
            Đổi voucher bằng điểm
          </h3>
          {rewards.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Hiện chưa có voucher để đổi.</p>
          ) : (
            <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {rewards.map((reward, index) => {
                const rewardPointsCost = safeCount(reward.pointsCost);
                const rewardCanRedeem = reward.canRedeem === true;
                const rewardDisabled = !rewardCanRedeem || points < rewardPointsCost || redeemBusy;
                const rewardDescription =
                  typeof reward.description === "string" && reward.description.trim() ? reward.description : "";
                return (
                  <li
                    key={`${reward.key}-${index}`}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-[#FAFAFA] p-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="break-words text-sm font-bold text-slate-900">{reward.label}</p>
                        <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold tabular-nums text-amber-800">
                          {rewardPointsCost.toLocaleString("vi-VN")} điểm
                        </span>
                      </div>
                      {rewardDescription ? <p className="mt-1 text-xs text-slate-600">{rewardDescription}</p> : null}
                      <p className="mt-2 text-xs font-semibold text-[#0066CC]">{formatVND(reward.discountVnd)}</p>
                    </div>
                    <button
                      type="button"
                      disabled={rewardDisabled}
                      onClick={() => openRedeemDialog(reward)}
                      aria-label={`Đổi voucher ${reward.label}`}
                      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-slate-950 px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                    >
                      <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                      Đổi voucher
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {redeemSuccess ? (
        <div
          ref={successFocusRef}
          role="status"
          tabIndex={-1}
          className={`mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 ${FOCUS_RING}`}
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <div className="min-w-0 text-xs text-emerald-900">
              <p className="font-bold">Đã đổi voucher {redeemSuccess.label}.</p>
              {redeemSuccess.couponCode ? (
                <p className="mt-1">
                  Mã voucher:{" "}
                  <code className="break-all rounded-lg border border-emerald-200 bg-white px-2 py-1 font-mono text-xs font-bold text-emerald-800">
                    {redeemSuccess.couponCode}
                  </code>
                </p>
              ) : (
                <p className="mt-1">Chưa có mã voucher.</p>
              )}
              {redeemSuccess.expiresAt ? (
                <p className="mt-1">Hạn sử dụng: {formatDateVi(redeemSuccess.expiresAt)}</p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {redemptions ? (
        <div
          ref={redemptionsSectionRef}
          tabIndex={-1}
          className={`mt-5 border-t border-slate-100 pt-5 ${FOCUS_RING}`}
        >
          <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Lịch sử đổi voucher
          </h3>
          {redemptions.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">Bạn chưa đổi voucher nào.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {redemptions.map((item) => {
                const status = REDEMPTION_STATUS_META[item.status] ?? {
                  label: "Không xác định",
                  badgeClass: DEFAULT_BADGE_CLASS,
                };
                const expiresLabel = formatDateVi(item.expiresAt);
                const couponCode =
                  typeof item.couponCode === "string" && item.couponCode.trim() ? item.couponCode.trim() : null;
                return (
                  <li key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-xs font-bold text-slate-900">{item.rewardLabel}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {formatVND(item.discountVnd)} · {safeCount(item.pointsCost).toLocaleString("vi-VN")} điểm
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-bold ${status.badgeClass}`}
                      >
                        {status.label}
                      </span>
                    </div>
                    {couponCode ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <code className="min-w-0 break-all rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-bold text-[#0066CC]">
                          {couponCode}
                        </code>
                        <button
                          type="button"
                          onClick={() => void copyCoupon(item.id, couponCode)}
                          aria-label={`Sao chép mã voucher ${item.rewardLabel}`}
                          className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-slate-300 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer ${FOCUS_RING}`}
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          Sao chép
                        </button>
                      </div>
                    ) : (
                      <p className="mt-2 text-[11px] text-slate-500">Chưa có mã voucher.</p>
                    )}
                    {copyFeedback?.id === item.id ? (
                      <p
                        role={copyFeedback.ok ? "status" : "alert"}
                        className={`mt-2 text-[11px] font-semibold ${
                          copyFeedback.ok ? "text-emerald-700" : "text-red-700"
                        }`}
                      >
                        {copyFeedback.ok
                          ? "Đã sao chép"
                          : "Không thể sao chép. Vui lòng sao chép thủ công."}
                      </p>
                    ) : null}
                    {expiresLabel ? (
                      <p className="mt-2 text-[11px] text-slate-500">Hạn sử dụng: {expiresLabel}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {selectedReward ? (
        <RedeemConfirmDialog
          reward={selectedReward}
          availablePoints={points}
          busy={redeemBusy}
          error={redeemError}
          successFocusRef={successFocusRef}
          sectionFocusRef={redemptionsSectionRef}
          onClose={() => {
            if (redeemBusy) return;
            setSelectedReward(null);
            setRedeemError("");
          }}
          onConfirm={() => void confirmRedeem()}
        />
      ) : null}
    </section>
  );
}
