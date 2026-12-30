"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Award, CheckCircle2, Crown, Gift, Sparkles, Users } from "lucide-react";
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

export interface CustomerLoyalty {
  tier: LoyaltyTier;
  tierLabel: string;
  points: number;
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

/** Progress share (0..100) toward the next tier, clamped for defensive rendering. */
export function loyaltyProgressPercent(points: number, requiredPoints: number): number {
  if (!Number.isFinite(points) || !Number.isFinite(requiredPoints) || requiredPoints <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((points / requiredPoints) * 100)));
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

  const retry = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    if (!token) {
      setLoyalty(null);
      setLoading(false);
      setError("");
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
    nextTier ? safeCount(nextTier.remainingPoints ?? Math.max(0, requiredPoints - points)) : 0,
  );
  const progressPercent = loyaltyProgressPercent(points, requiredPoints);
  const nextTierLabel = nextTier ? tierLabelOf(nextTier.tier, nextTier.tierLabel) : "";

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
            <span className="block text-[10px] font-semibold tracking-[0.16em] text-[#C9C5BD]">Điểm thưởng</span>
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
                {points.toLocaleString("vi-VN")} / {requiredPoints.toLocaleString("vi-VN")} điểm
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={`Tiến độ lên hạng ${nextTierLabel}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              aria-valuetext={`${points.toLocaleString("vi-VN")} / ${requiredPoints.toLocaleString("vi-VN")} điểm`}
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
    </section>
  );
}
