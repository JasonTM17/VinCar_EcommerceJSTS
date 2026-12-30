"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, DatePicker, Form, Input, Modal, Popconfirm, Select, Space, Table, Typography } from "antd";
import type { DatePickerProps, TableProps } from "antd";
import dayjs from "dayjs";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { AdminLegacyDarkSurface } from "@/components/admin/AdminLegacyDarkSurface";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { ModalFormError } from "@/components/admin/antd/ModalFormError";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { PromotionsSection } from "@/components/admin/marketing/PromotionsSection";

type MarketingOverview = {
  coupons?: { active?: number; totalRedemptions?: number; totalDiscountVnd?: string | number };
  campaigns?: { running?: number; totalSpendVnd?: string | number; attributedValueVnd?: string | number };
  newsletter?: { subscribers?: number };
  topCampaigns?: Campaign[];
};

type CampaignStats = {
  sent?: number;
  opened?: number;
  clicked?: number;
  subscribed?: number;
  converted?: number;
  spendVnd?: string | number;
  convertedValueVnd?: string | number;
  ctr?: number;
  cvr?: number;
  roas?: number | null;
};

type Campaign = {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  status: string;
  budgetVnd?: string | number;
  stats?: CampaignStats;
  couponRedemptions?: number;
  couponDiscountVnd?: string | number;
  startsAt?: string;
  endsAt?: string;
};

type Coupon = {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue?: string | number;
  maxDiscountVnd?: string | number | null;
  minOrderVnd?: string | number;
  usageLimit?: number | null;
  /** Prisma include shape: usage is returned as _count.redemptions. */
  _count?: { redemptions?: number };
  perUserLimit?: number;
  status: string;
  startsAt?: string;
  endsAt?: string;
};

type CampaignSeriesDay = {
  date: string;
  sent: number;
  opened: number;
  clicked: number;
  subscribed: number;
  converted: number;
  spendVnd: string | number;
  attributedValueVnd: string | number;
};

/** GET /admin/campaigns/:id/stats — số liệu sâu theo chiến dịch (phễu, hiệu suất chi tiêu, mã giảm giá, chuỗi 30 ngày). */
type CampaignDetail = {
  campaignId: string;
  code: string;
  name: string;
  status: string;
  funnel: { sent: number; opened: number; clicked: number; subscribed: number; converted: number };
  spendVnd: string | number;
  attributedValueVnd: string | number;
  roas: number | null;
  ctr?: number;
  cvr?: number;
  couponRedemptions: number;
  couponDiscountVnd: string | number;
  series30d: CampaignSeriesDay[];
  truncated?: boolean;
};

type Subscriber = { id: string; email: string; status: string; source?: string | null; campaignId?: string | null; createdAt: string };

type BannerRow = {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  linkUrl: string | null;
  placement: string;
  status: string;
  priority: number;
  startsAt: string | null;
  endsAt: string | null;
};

const BANNER_PLACEMENTS = [
  { value: "HOME_HERO", label: "Trang chủ" },
  { value: "HOME_STRIP", label: "Dải trang chủ" },
  { value: "VEHICLE_DETAIL", label: "Chi tiết xe" },
  { value: "CHECKOUT", label: "Thanh toán" },
];

const FUNNEL_TYPES = [
  { value: "SENT", label: "Đã gửi" },
  { value: "OPENED", label: "Đã mở" },
  { value: "CLICKED", label: "Đã bấm" },
  { value: "SUBSCRIBED", label: "Đăng ký" },
];

function toDateTimeLocal(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

type CreateCouponBody = {
  code: string;
  name: string;
  discountType: string;
  discountValue: string;
  maxDiscountVnd?: string;
  minOrderVnd?: string;
  startsAt: string;
  endsAt: string;
  usageLimit?: number;
  perUserLimit: number;
};

const CAMPAIGN_CHANNELS = ["EMAIL", "SMS", "PUSH", "BANNER", "SOCIAL", "AFFILIATE"];
const CAMPAIGN_OBJECTIVES = ["AWARENESS", "TRAFFIC", "LEADS", "SALES"];
const COUPON_TYPES = ["PERCENTAGE", "FIXED"];

const CAMPAIGN_CHANNEL_LABELS: Record<string, string> = {
  EMAIL: "Thư điện tử",
  SMS: "Tin nhắn",
  PUSH: "Thông báo đẩy",
  BANNER: "Biểu ngữ",
  SOCIAL: "Mạng xã hội",
  AFFILIATE: "Đối tác liên kết",
};
const CAMPAIGN_OBJECTIVE_LABELS: Record<string, string> = {
  AWARENESS: "Nhận biết thương hiệu",
  TRAFFIC: "Lượt truy cập",
  LEADS: "Khách tiềm năng",
  SALES: "Doanh số",
};
const COUPON_TYPE_LABELS: Record<string, string> = {
  PERCENTAGE: "Theo phần trăm",
  FIXED: "Số tiền cố định",
};
const enumLabel = (labels: Record<string, string>, value: string | undefined) => labels[value ?? ""] ?? value ?? "—";

/** Giá trị DatePicker (dayjs) — lấy từ tham số `date` của disabledDate, luôn là Dayjs đơn. */
type PickerValue = NonNullable<Parameters<NonNullable<DatePickerProps["disabledDate"]>>[0]>;

const vnd = (value: string | number | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")} ₫`;

const num = (value: number | string | null | undefined) => Number(value ?? 0);
const metric = (value: number | null | undefined, suffix: string) =>
  `${Number(value ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}${suffix}`;
const token = () => localStorage.getItem(STORAGE_KEYS.token);

/** Mini hand-rolled CSS bar chart for the 30-day per-campaign series (no chart dependency). */
function MiniBars({ data, color, format }: { data: Array<{ label: string; value: number }>; color: string; format: (v: number) => string }) {
  const max = Math.max(1, ...data.map((point) => point.value));
  return (
    <div className="flex h-24 items-end gap-[2px]">
      {data.map((point) => (
        <div
          key={point.label}
          className="min-w-[4px] flex-1 rounded-t-[2px]"
          style={{ height: `${Math.max(point.value > 0 ? 2 : 0, (point.value / max) * 100)}%`, backgroundColor: color }}
          title={`${point.label}: ${format(point.value)}`}
        />
      ))}
    </div>
  );
}

/** Expandable row: 30-day spend vs attributed value for one campaign. */
function CampaignSeriesDetail({ detail, loading }: { detail?: CampaignDetail; loading?: boolean }) {
  if (loading) return <Typography.Text type="secondary">Đang tải thống kê chi tiết…</Typography.Text>;
  if (!detail) return <Typography.Text type="secondary">Chưa có dữ liệu thống kê cho chiến dịch này.</Typography.Text>;
  const series = Array.isArray(detail.series30d) ? detail.series30d : [];
  const funnel = detail.funnel;
  return (
    <div className="space-y-4 border-t border-white/5 bg-[#010f1f]/45 p-4">
      {detail.truncated && (
        <Alert
          type="warning"
          showIcon
          title="Chuỗi 30 ngày chỉ hiển thị một phần"
          description="Chiến dịch có hơn 10.000 sự kiện trong 30 ngày qua; biểu đồ giữ các ngày gần nhất còn tổng phễu và doanh thu vẫn chính xác."
        />
      )}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["Đã gửi", funnel.sent],
            ["Đã mở", funnel.opened],
            ["Đã bấm", funnel.clicked],
            ["Đăng ký", funnel.subscribed],
            ["Quy đổi", funnel.converted],
            ["Lượt dùng mã giảm giá", detail.couponRedemptions],
          ] as Array<[string, number]>
        ).map(([label, value]) => (
          <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs">
            <span className="text-[#8a919e]">{label}</span>
            <strong className="tabular-nums text-[#d4e4fa]">{Number(value ?? 0).toLocaleString("vi-VN")}</strong>
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs">
          <span className="text-[#8a919e]">Giảm giá từ mã ưu đãi</span>
          <strong className="text-[#d4e4fa]">{vnd(detail.couponDiscountVnd)}</strong>
        </span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-semibold text-[#8a919e]">Chi tiêu 30 ngày (₫/ngày)</div>
          <MiniBars data={series.map((d) => ({ label: d.date, value: Number(d.spendVnd ?? 0) }))} color="#fbbf24" format={(v) => vnd(v)} />
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-[#8a919e]">Giá trị quy về 30 ngày (₫/ngày)</div>
          <MiniBars data={series.map((d) => ({ label: d.date, value: Number(d.attributedValueVnd ?? 0) }))} color="#3b9dff" format={(v) => vnd(v)} />
        </div>
      </div>
    </div>
  );
}

function couponValueText(coupon: Coupon) {
  if (coupon.discountType === "PERCENTAGE") {
    return `${(Number(coupon.discountValue ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
  }
  return vnd(coupon.discountValue);
}

/** Coupon status shown to operators: enabled-but-expired/not-started is surfaced honestly. */
function couponEffectiveState(coupon: Coupon): { status: string; label: string } {
  if (coupon.status !== "ACTIVE") return { status: "DISABLED", label: "Tắt" };
  const now = Date.now();
  if (coupon.endsAt && new Date(coupon.endsAt).getTime() < now) return { status: "EXPIRED", label: "Hết hạn" };
  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) return { status: "PENDING", label: "Sắp diễn ra" };
  return { status: "RUNNING", label: "Đang chạy" };
}

export default function AdminMarketing() {
  const { message } = App.useApp();
  const [overview, setOverview] = useState<MarketingOverview | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [banners, setBanners] = useState<BannerRow[]>([]);
  const [campaignDetails, setCampaignDetails] = useState<Record<string, CampaignDetail>>({});
  const [statsLoadingId, setStatsLoadingId] = useState<string | null>(null);
  const [statsErrors, setStatsErrors] = useState<Record<string, string>>({});
  const [expandedCampaignId, setExpandedCampaignId] = useState<string | null>(null);
  const [subscriberFilter, setSubscriberFilter] = useState<"ALL" | "SUBSCRIBED" | "UNSUBSCRIBED">("ALL");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [failedSections, setFailedSections] = useState<string[]>([]);
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [showCouponForm, setShowCouponForm] = useState(false);
  const [editCampaign, setEditCampaign] = useState<Campaign | null>(null);
  const [eBudget, setEBudget] = useState("");
  const [eStartsAt, setEStartsAt] = useState<PickerValue | null>(null);
  const [eEndsAt, setEEndsAt] = useState<PickerValue | null>(null);

  const [cCode, setCCode] = useState("");
  const [cName, setCName] = useState("");
  const [cChannel, setCChannel] = useState(CAMPAIGN_CHANNELS[0]);
  const [cObjective, setCObjective] = useState("SALES");
  const [cBudget, setCBudget] = useState("");
  const [cStartsAt, setCStartsAt] = useState<PickerValue | null>(null);
  const [cEndsAt, setCEndsAt] = useState<PickerValue | null>(null);

  const [pCode, setPCode] = useState("");
  const [pName, setPName] = useState("");
  const [pType, setPType] = useState("PERCENTAGE");
  const [pValue, setPValue] = useState("");
  const [pMaxDiscount, setPMaxDiscount] = useState("");
  const [pMinOrder, setPMinOrder] = useState("");
  const [pStartsAt, setPStartsAt] = useState<PickerValue | null>(null);
  const [pEndsAt, setPEndsAt] = useState<PickerValue | null>(null);
  const [pUsageLimit, setPUsageLimit] = useState("");
  const [pPerUserLimit, setPPerUserLimit] = useState("1");

  const [spendDrafts, setSpendDrafts] = useState<Record<string, string>>({});
  const [funnelType, setFunnelType] = useState<Record<string, string>>({});
  const [funnelCount, setFunnelCount] = useState<Record<string, string>>({});
  const [showBannerForm, setShowBannerForm] = useState(false);
  const [bannerId, setBannerId] = useState<string | null>(null);
  const [bTitle, setBTitle] = useState("");
  const [bSubtitle, setBSubtitle] = useState("");
  const [bImage, setBImage] = useState("");
  const [bLink, setBLink] = useState("");
  const [bPlacement, setBPlacement] = useState("HOME_HERO");
  const [bPriority, setBPriority] = useState("0");
  const [bStartsAt, setBStartsAt] = useState("");
  const [bEndsAt, setBEndsAt] = useState("");

  /**
   * Deep stats (30-day series + exact funnel) are fetched lazily when a row is
   * expanded. The campaign list already carries funnel/money/coupon numbers, so
   * loading the page no longer fires up to 50 parallel stats requests.
   */
  const loadCampaignDetail = useCallback(async (id: string) => {
    setStatsLoadingId(id);
    setStatsErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const detail = await apiFetch<CampaignDetail>(`/admin/campaigns/${id}/stats`, { token: token() });
      setCampaignDetails((prev) => ({ ...prev, [id]: detail }));
    } catch (e) {
      setStatsErrors((prev) => ({ ...prev, [id]: apiErrorMessageVi(e) }));
    } finally {
      setStatsLoadingId((prev) => (prev === id ? null : prev));
    }
  }, []);

  const load = useCallback(async () => {
    setError("");
    const auth = { token: token() };
    // Năm nguồn dữ liệu độc lập: một API lỗi không được kéo cả trang về trạng
    // thái "chưa có dữ liệu" — bảng của nguồn đó báo lỗi, các bảng khác vẫn dùng được.
    const results = await Promise.allSettled([
      apiFetch<MarketingOverview>("/admin/marketing/overview", auth),
      apiFetch<Campaign[]>("/admin/campaigns", auth),
      apiFetch<Coupon[]>("/admin/coupons", auth),
      apiFetch<Subscriber[]>("/admin/newsletter/subscribers", auth),
      apiFetch<BannerRow[]>("/admin/banners", auth),
    ]);
    const failures: string[] = [];
    function settled<T>(result: (typeof results)[number], label: string): T | null {
      if (result.status === "fulfilled") return result.value as T;
      failures.push(label);
      return null;
    }
    const overviewResult = settled<MarketingOverview>(results[0], "tổng quan");
    const campaignResult = settled<Campaign[]>(results[1], "chiến dịch");
    const couponResult = settled<Coupon[]>(results[2], "mã giảm giá");
    const subscriberResult = settled<Subscriber[]>(results[3], "bản tin");
    const bannerResult = settled<BannerRow[]>(results[4], "biểu ngữ");

    if (overviewResult) setOverview(overviewResult);
    if (campaignResult) setCampaigns(Array.isArray(campaignResult) ? campaignResult : []);
    if (couponResult) setCoupons(Array.isArray(couponResult) ? couponResult : []);
    if (subscriberResult) setSubscribers(Array.isArray(subscriberResult) ? subscriberResult : []);
    if (bannerResult) setBanners(Array.isArray(bannerResult) ? bannerResult : []);
    if (failures.length === 0) {
      setCampaignDetails({});
      setStatsErrors({});
      setExpandedCampaignId(null);
    }
    setFailedSections(failures);
    if (failures.length > 0) setError(`Không tải được: ${failures.join(", ")}.`);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  useEffect(() => {
    if (notice) void message.success(notice);
  }, [notice, message]);

  async function createCampaign() {
    if (!cCode.trim() || !cName.trim() || !cStartsAt || !cEndsAt) {
      setError("Vui lòng nhập đầy đủ mã, tên và thời gian bắt đầu/kết thúc của chiến dịch.");
      return;
    }
    if (cStartsAt.valueOf() > cEndsAt.valueOf()) {
      setError("Thời điểm bắt đầu chiến dịch phải trước hoặc bằng thời điểm kết thúc.");
      return;
    }
    const budget = cBudget.trim() ? Number(cBudget) : 0;
    if (!Number.isFinite(budget) || budget < 0) {
      setError("Ngân sách chiến dịch không hợp lệ.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/campaigns", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          code: cCode.trim(),
          name: cName.trim(),
          channel: cChannel,
          objective: cObjective,
          budgetVnd: String(Math.round(budget)),
          startsAt: cStartsAt.toISOString(),
          endsAt: cEndsAt.toISOString(),
        }),
      });
      setNotice(`Đã tạo chiến dịch ${cCode.trim()}.`);
      setCCode("");
      setCName("");
      setCBudget("");
      setCStartsAt(null);
      setCEndsAt(null);
      setShowCampaignForm(false);
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  function openCampaignEdit(row: Campaign) {
    setError("");
    setEditCampaign(row);
    setEBudget(String(row.budgetVnd ?? "0"));
    setEStartsAt(dayjs(row.startsAt) as PickerValue);
    setEEndsAt(dayjs(row.endsAt) as PickerValue);
  }

  async function saveCampaignEdit() {
    if (!editCampaign) return;
    const budget = Number(eBudget);
    if (!Number.isFinite(budget) || budget < 0) {
      setError("Ngân sách chiến dịch không hợp lệ.");
      return;
    }
    if (!eStartsAt || !eEndsAt) {
      setError("Vui lòng chọn thời gian bắt đầu và kết thúc.");
      return;
    }
    if (eStartsAt.valueOf() >= eEndsAt.valueOf()) {
      setError("Thời điểm kết thúc phải sau thời điểm bắt đầu.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiFetch(`/admin/campaigns/${editCampaign.id}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({
          budgetVnd: String(Math.round(budget)),
          startsAt: eStartsAt.toISOString(),
          endsAt: eEndsAt.toISOString(),
        }),
      });
      setNotice(`Đã cập nhật chiến dịch ${editCampaign.code}.`);
      setEditCampaign(null);
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function setCampaignStatus(id: string, status: "RUNNING" | "PAUSED" | "COMPLETED") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice("Đã cập nhật trạng thái chiến dịch.");
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  async function recordSpend(id: string) {
    const amount = Number(spendDrafts[id] ?? "");
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Vui lòng nhập số tiền chi phí hợp lệ.");
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/spend`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ amountVnd: String(Math.round(amount)) }),
      });
      setSpendDrafts((prev) => ({ ...prev, [id]: "" }));
      setNotice("Đã ghi nhận chi phí cho chiến dịch.");
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  async function recordFunnel(id: string) {
    const raw = (funnelCount[id] ?? "").trim();
    const count = raw === "" ? 1 : Number(raw);
    if (!Number.isInteger(count) || count < 1 || count > 100000) {
      setError("Số lượt phễu phải là số nguyên từ 1 đến 100000.");
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/events`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ type: funnelType[id] ?? "SENT", count }),
      });
      setFunnelCount((prev) => ({ ...prev, [id]: "" }));
      setNotice("Đã ghi nhận sự kiện phễu.");
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  function openBanner(row?: BannerRow) {
    setBannerId(row?.id ?? null);
    setBTitle(row?.title ?? "");
    setBSubtitle(row?.subtitle ?? "");
    setBImage(row?.imageUrl ?? "");
    setBLink(row?.linkUrl ?? "");
    setBPlacement(row?.placement ?? "HOME_HERO");
    setBPriority(String(row?.priority ?? 0));
    setBStartsAt(toDateTimeLocal(row?.startsAt ?? null));
    setBEndsAt(toDateTimeLocal(row?.endsAt ?? null));
    setError("");
    setShowBannerForm(true);
  }

  async function saveBanner() {
    if (!bTitle.trim() || !bImage.trim()) {
      setError("Vui lòng nhập tiêu đề và ảnh biểu ngữ.");
      return;
    }
    const priority = Number(bPriority || "0");
    if (!Number.isInteger(priority) || priority < 0 || priority > 10000) {
      setError("Độ ưu tiên phải là số nguyên từ 0 đến 10000.");
      return;
    }
    if (bStartsAt && bEndsAt && new Date(bStartsAt).getTime() > new Date(bEndsAt).getTime()) {
      setError("Thời điểm bắt đầu biểu ngữ phải trước hoặc bằng thời điểm kết thúc.");
      return;
    }
    const body = {
      title: bTitle.trim(),
      subtitle: bSubtitle.trim() || null,
      imageUrl: bImage.trim(),
      linkUrl: bLink.trim() || null,
      placement: bPlacement,
      priority,
      startsAt: bStartsAt ? new Date(bStartsAt).toISOString() : null,
      endsAt: bEndsAt ? new Date(bEndsAt).toISOString() : null,
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (bannerId) {
        await apiFetch(`/admin/banners/${bannerId}`, { method: "PATCH", token: token(), body: JSON.stringify(body) });
        setNotice("Đã cập nhật biểu ngữ.");
      } else {
        await apiFetch("/admin/banners", { method: "POST", token: token(), body: JSON.stringify(body) });
        setNotice("Đã tạo biểu ngữ.");
      }
      setShowBannerForm(false);
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function setBannerVisibility(row: BannerRow, status: "ACTIVE" | "HIDDEN") {
    setBusyId(row.id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/banners/${row.id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice(status === "HIDDEN" ? "Đã ẩn biểu ngữ." : "Đã hiện biểu ngữ.");
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  async function createCoupon() {
    const code = pCode.trim().toUpperCase();
    if (!code || !pName.trim() || !pValue.trim() || !pStartsAt || !pEndsAt) {
      setError("Vui lòng nhập đầy đủ mã, tên, giá trị và thời gian bắt đầu/kết thúc của mã giảm giá.");
      return;
    }
    if (pStartsAt.valueOf() > pEndsAt.valueOf()) {
      setError("Thời điểm bắt đầu mã giảm giá phải trước hoặc bằng thời điểm kết thúc.");
      return;
    }
    const value = Number(pValue);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Giá trị giảm giá phải lớn hơn 0.");
      return;
    }
    // Operators type percentages (10 = 10%); the API stores basis points.
    const discountValue = pType === "PERCENTAGE" ? Math.round(value * 100) : Math.round(value);
    if (pType === "PERCENTAGE" && value > 50) {
      setError("Mức giảm theo phần trăm tối đa 50%.");
      return;
    }
    if (discountValue <= 0) {
      setError("Giá trị giảm giá quá nhỏ.");
      return;
    }
    const perUser = pPerUserLimit.trim() ? Number(pPerUserLimit) : 1;
    if (!Number.isFinite(perUser) || perUser < 1) {
      setError("Giới hạn mỗi người dùng không hợp lệ.");
      return;
    }
    if (pUsageLimit.trim() && (!Number.isFinite(Number(pUsageLimit)) || Number(pUsageLimit) < 1)) {
      setError("Giới hạn lượt dùng không hợp lệ.");
      return;
    }
    const maxDiscount = pMaxDiscount.trim() ? Number(pMaxDiscount) : null;
    if (maxDiscount !== null && (!Number.isFinite(maxDiscount) || maxDiscount < 0)) {
      setError("Mức giảm tối đa không hợp lệ.");
      return;
    }
    const minOrder = pMinOrder.trim() ? Number(pMinOrder) : null;
    if (minOrder !== null && (!Number.isFinite(minOrder) || minOrder < 0)) {
      setError("Đơn hàng tối thiểu không hợp lệ.");
      return;
    }
    const body: CreateCouponBody = {
      code,
      name: pName.trim(),
      discountType: pType,
      discountValue: String(discountValue),
      startsAt: pStartsAt.toISOString(),
      endsAt: pEndsAt.toISOString(),
      perUserLimit: Math.round(perUser),
      ...(maxDiscount !== null ? { maxDiscountVnd: String(Math.round(maxDiscount)) } : {}),
      ...(minOrder !== null ? { minOrderVnd: String(Math.round(minOrder)) } : {}),
      ...(pUsageLimit.trim() ? { usageLimit: Math.round(Number(pUsageLimit)) } : {}),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/coupons", {
        method: "POST",
        token: token(),
        body: JSON.stringify(body),
      });
      setNotice(`Đã tạo mã giảm giá ${code}.`);
      setPCode("");
      setPName("");
      setPValue("");
      setPMaxDiscount("");
      setPMinOrder("");
      setPStartsAt(null);
      setPEndsAt(null);
      setPUsageLimit("");
      setPPerUserLimit("1");
      setShowCouponForm(false);
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function setCouponStatus(id: string, status: "ACTIVE" | "DISABLED") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/coupons/${id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice("Đã cập nhật trạng thái mã giảm giá.");
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  const cards = overview
    ? [
        ["Chiến dịch đang chạy", String(overview.campaigns?.running ?? 0)],
        ["Tổng chi tiêu", vnd(overview.campaigns?.totalSpendVnd ?? "0")],
        ["Giá trị quy về chiến dịch", vnd(overview.campaigns?.attributedValueVnd ?? "0")],
        ["Mã giảm giá đang hoạt động", String(overview.coupons?.active ?? 0)],
        ["Lượt dùng mã giảm giá", String(overview.coupons?.totalRedemptions ?? 0)],
        ["Người đăng ký bản tin", String(overview.newsletter?.subscribers ?? 0)],
      ]
    : [];

  const sectionFailed = (section: string) => failedSections.includes(section);

  /** Empty state honest: nguồn dữ liệu lỗi thì báo lỗi, không giả vờ "chưa có". */
  const emptyFor = (section: string, title: string, hint: string) =>
    sectionFailed(section) ? (
      <TableEmpty title="Không tải được dữ liệu" hint="Nhấn “Thử lại” ở thông báo phía trên." />
    ) : (
      <TableEmpty title={title} hint={hint} />
    );

  const campaignColumns: TableProps<Campaign>["columns"] = [
    {
      title: "Mã",
      dataIndex: "code",
      render: (value: string) => <span className="font-mono text-xs">{value}</span>,
    },
    {
      title: "Tên",
      dataIndex: "name",
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    { title: "Kênh", dataIndex: "channel", render: (value: string) => enumLabel(CAMPAIGN_CHANNEL_LABELS, value) },
    { title: "Mục tiêu", dataIndex: "objective", render: (value: string) => enumLabel(CAMPAIGN_OBJECTIVE_LABELS, value) },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Ngân sách", dataIndex: "budgetVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Chi tiêu", render: (_, c) => vnd(c.stats?.spendVnd ?? "0") },
    { title: "Giá trị", render: (_, c) => vnd(c.stats?.convertedValueVnd ?? "0") },
    { title: "Đã gửi", render: (_, c) => Number(c.stats?.sent ?? 0).toLocaleString("vi-VN") },
    { title: "Đã mở", render: (_, c) => Number(c.stats?.opened ?? 0).toLocaleString("vi-VN") },
    { title: "Đã bấm", render: (_, c) => Number(c.stats?.clicked ?? 0).toLocaleString("vi-VN") },
    { title: "Đăng ký", render: (_, c) => Number(c.stats?.subscribed ?? 0).toLocaleString("vi-VN") },
    { title: "Tỷ lệ bấm", render: (_, c) => metric(c.stats?.ctr, "%") },
    { title: "Tỷ lệ chuyển đổi", render: (_, c) => metric(c.stats?.cvr, "%") },
    { title: "Doanh thu/chi phí", render: (_, c) => (c.stats?.roas == null ? "—" : metric(c.stats.roas, "x")) },
    {
      title: "Thao tác",
      render: (_, c) => (
        <Space orientation="vertical" size={8}>
          <Space wrap size={8}>
            {c.status === "RUNNING" ? (
              <Button size="small" loading={busyId === c.id} onClick={() => setCampaignStatus(c.id, "PAUSED")}>
                Tạm dừng
              </Button>
            ) : (
              <Button size="small" type="primary" loading={busyId === c.id} onClick={() => setCampaignStatus(c.id, "RUNNING")}>
                Chạy
              </Button>
            )}
            <Button size="small" onClick={() => openCampaignEdit(c)} disabled={busyId === c.id}>
              Sửa kế hoạch
            </Button>
            {(c.status === "RUNNING" || c.status === "PAUSED") && (
              <Popconfirm
                title={`Đánh dấu hoàn thành chiến dịch ${c.code}?`}
                okText="Hoàn thành"
                cancelText="Hủy"
                onConfirm={() => setCampaignStatus(c.id, "COMPLETED")}
              >
                <Button size="small" disabled={busyId === c.id}>
                  Hoàn thành
                </Button>
              </Popconfirm>
            )}
            <Input
              type="number"
              min={0}
              value={spendDrafts[c.id] ?? ""}
              onChange={(e) => setSpendDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
              placeholder="Số tiền (₫)"
              aria-label={`Số tiền chi phí cho chiến dịch ${c.code}`}
              style={{ width: 112 }}
              disabled={busyId === c.id}
            />
            <Button size="small" loading={busyId === c.id} onClick={() => recordSpend(c.id)}>
              Ghi nhận chi phí
            </Button>
          </Space>
          <Space wrap size={8}>
            <Select
              aria-label={`Loại sự kiện phễu ${c.code}`}
              value={funnelType[c.id] ?? "SENT"}
              onChange={(value) => setFunnelType((prev) => ({ ...prev, [c.id]: value }))}
              options={FUNNEL_TYPES}
              style={{ width: 130 }}
              disabled={busyId === c.id}
            />
            <Input
              type="number"
              min={1}
              max={100000}
              value={funnelCount[c.id] ?? ""}
              onChange={(e) => setFunnelCount((prev) => ({ ...prev, [c.id]: e.target.value }))}
              placeholder="Số lượt"
              aria-label={`Số lượt phễu cho chiến dịch ${c.code}`}
              style={{ width: 96 }}
              disabled={busyId === c.id}
            />
            <Button size="small" loading={busyId === c.id} onClick={() => recordFunnel(c.id)}>
              Ghi phễu
            </Button>
          </Space>
        </Space>
      ),
    },
  ];

  // Bảng thống kê chi tiết theo chiến dịch — số liệu lấy từ /admin/campaigns/:id/stats,
  // fallback về stats của endpoint list khi chi tiết chưa tải xong.
  const campaignStatsColumns: TableProps<Campaign>["columns"] = [
    {
      title: "Chiến dịch",
      render: (_, c) => (
        <span>
          <span className="font-semibold">{c.name}</span> <span className="font-mono text-xs text-[#8a919e]">({c.code})</span>
        </span>
      ),
    },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Đã gửi", render: (_, c) => num(campaignDetails[c.id]?.funnel.sent ?? c.stats?.sent).toLocaleString("vi-VN") },
    { title: "Đã mở", render: (_, c) => num(campaignDetails[c.id]?.funnel.opened ?? c.stats?.opened).toLocaleString("vi-VN") },
    { title: "Đã bấm", render: (_, c) => num(campaignDetails[c.id]?.funnel.clicked ?? c.stats?.clicked).toLocaleString("vi-VN") },
    { title: "Đăng ký", render: (_, c) => num(campaignDetails[c.id]?.funnel.subscribed ?? c.stats?.subscribed).toLocaleString("vi-VN") },
    { title: "Quy đổi", render: (_, c) => num(campaignDetails[c.id]?.funnel.converted ?? c.stats?.converted).toLocaleString("vi-VN") },
    { title: "Chi tiêu", render: (_, c) => vnd(campaignDetails[c.id]?.spendVnd ?? c.stats?.spendVnd ?? "0") },
    { title: "Giá trị quy về", render: (_, c) => vnd(campaignDetails[c.id]?.attributedValueVnd ?? c.stats?.convertedValueVnd ?? "0") },
    {
      title: "Doanh thu/chi phí",
      render: (_, c) => {
        const roas = campaignDetails[c.id]?.roas ?? c.stats?.roas;
        return roas == null ? "—" : metric(roas, "x");
      },
    },
    {
      title: "Lượt dùng mã giảm giá",
      render: (_, c) => num(campaignDetails[c.id]?.couponRedemptions ?? c.couponRedemptions).toLocaleString("vi-VN"),
    },
    {
      title: "Giảm giá từ mã ưu đãi",
      render: (_, c) => vnd(campaignDetails[c.id]?.couponDiscountVnd ?? c.couponDiscountVnd ?? 0),
    },
  ];

  const couponColumns: TableProps<Coupon>["columns"] = [
    {
      title: "Mã",
      dataIndex: "code",
      render: (value: string) => <span className="font-mono text-xs">{value}</span>,
    },
    {
      title: "Tên",
      dataIndex: "name",
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    { title: "Loại", dataIndex: "discountType", render: (value: string) => enumLabel(COUPON_TYPE_LABELS, value) },
    { title: "Giá trị", render: (_, c) => couponValueText(c) },
    { title: "Đơn tối thiểu", render: (_, c) => vnd(c.minOrderVnd ?? 0) },
    {
      title: "Hiệu lực",
      render: (_, c) =>
        c.startsAt || c.endsAt ? (
          <span className="text-xs">
            {c.startsAt ? new Date(c.startsAt).toLocaleString("vi-VN") : "—"} →{" "}
            {c.endsAt ? new Date(c.endsAt).toLocaleString("vi-VN") : "—"}
          </span>
        ) : (
          "—"
        ),
    },
    {
      title: "Lượt dùng",
      render: (_, c) => (
        <span>
          {Number(c._count?.redemptions ?? 0)} / {c.usageLimit == null ? "∞" : Number(c.usageLimit)}
        </span>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (_: string, c) => {
        const state = couponEffectiveState(c);
        return <StatusDotChip status={state.status} label={state.label} />;
      },
    },
    {
      title: "Thao tác",
      render: (_, c) =>
        c.status === "ACTIVE" ? (
          <Popconfirm
            title="Tắt mã giảm giá này?"
            okText="Tắt"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => setCouponStatus(c.id, "DISABLED")}
          >
            <Button size="small" danger loading={busyId === c.id}>
              Tắt
            </Button>
          </Popconfirm>
        ) : (
          <Button size="small" type="primary" loading={busyId === c.id} onClick={() => setCouponStatus(c.id, "ACTIVE")}>
            Bật
          </Button>
        ),
    },
  ];

  const campaignCodeById = new Map(campaigns.map((campaign) => [campaign.id, campaign.code]));
  const filteredSubscribers = subscribers.filter(
    (subscriber) => subscriberFilter === "ALL" || subscriber.status === subscriberFilter,
  );

  const subscriberColumns: TableProps<Subscriber>["columns"] = [
    { title: "Thư điện tử", dataIndex: "email" },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Nguồn", dataIndex: "source", render: (value: string | null | undefined) => value || "—" },
    {
      title: "Chiến dịch",
      dataIndex: "campaignId",
      render: (value: string | null | undefined) =>
        value ? <span className="font-mono text-xs">{campaignCodeById.get(value) ?? value}</span> : "—",
    },
    {
      title: "Ngày đăng ký",
      dataIndex: "createdAt",
      render: (value: string) => <span className="text-xs">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            failedSections.length > 0 ? (
              <Button size="small" onClick={() => void load()}>
                Thử lại
              </Button>
            ) : undefined
          }
        />
      )}
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>Vận hành tiếp thị</Typography.Title>

      {!loaded ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <KpiCard key={i} title="" value="" loading />
          ))}
        </section>
      ) : sectionFailed("tổng quan") ? (
        <Typography.Text type="secondary">Không tải được số liệu tổng quan.</Typography.Text>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          {cards.map(([label, value]) => (
            <KpiCard key={label} title={label} value={value} />
          ))}
        </section>
      )}

      <Card
        title="Chiến dịch"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded
                ? sectionFailed("chiến dịch")
                  ? "Không tải được danh sách"
                  : `${campaigns.length} chiến dịch`
                : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(""); setShowCampaignForm(true); }}>
              Tạo mới
            </Button>
          </Space>
        }
      >
        <Table<Campaign>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 1080 }}
          locale={{
            emptyText: emptyFor(
              "chiến dịch",
              "Chưa có chiến dịch",
              "Nhấn “Tạo mới” ở góc trên bên phải để tạo chiến dịch tiếp thị đầu tiên.",
            ),
          }}
          columns={campaignColumns}
          dataSource={campaigns}
        />
        <Modal
          open={showCampaignForm}
          title="Tạo mới chiến dịch"
          okText="Tạo chiến dịch"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createCampaign()}
          onCancel={() => setShowCampaignForm(false)}
          width={720}
        >
          <ModalFormError message={error} />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Điền thông tin rồi nhấn “Tạo chiến dịch” — form sẽ tự reset sau khi tạo.
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Mã chiến dịch">
              <Input aria-label="Mã chiến dịch" value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="HE_2026" />
            </Form.Item>
            <Form.Item label="Tên chiến dịch">
              <Input aria-label="Tên chiến dịch" value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Ưu đãi hè" />
            </Form.Item>
            <Form.Item label="Kênh">
              <Select
                aria-label="Kênh chiến dịch"
                value={cChannel}
                onChange={(value) => setCChannel(value)}
                options={CAMPAIGN_CHANNELS.map((ch) => ({ label: enumLabel(CAMPAIGN_CHANNEL_LABELS, ch), value: ch }))}
              />
            </Form.Item>
            <Form.Item label="Mục tiêu">
              <Select
                aria-label="Mục tiêu chiến dịch"
                value={cObjective}
                onChange={(value) => setCObjective(value)}
                options={CAMPAIGN_OBJECTIVES.map((o) => ({ label: enumLabel(CAMPAIGN_OBJECTIVE_LABELS, o), value: o }))}
              />
            </Form.Item>
            <Form.Item label="Ngân sách (₫)">
              <Input
                aria-label="Ngân sách chiến dịch"
                type="number"
                min={0}
                value={cBudget}
                onChange={(e) => setCBudget(e.target.value)}
                placeholder="50000000"
              />
            </Form.Item>
            <Form.Item label="Bắt đầu">
              <DatePicker aria-label="Thời điểm bắt đầu chiến dịch" showTime value={cStartsAt} onChange={(value) => setCStartsAt(value)} className="w-full" />
            </Form.Item>
            <Form.Item label="Kết thúc">
              <DatePicker aria-label="Thời điểm kết thúc chiến dịch" showTime value={cEndsAt} onChange={(value) => setCEndsAt(value)} className="w-full" />
            </Form.Item>
          </Form>
        </Modal>
        <Modal
          open={editCampaign !== null}
          title={editCampaign ? `Sửa kế hoạch ${editCampaign.code}` : "Sửa kế hoạch"}
          okText="Lưu thay đổi"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void saveCampaignEdit()}
          onCancel={() => setEditCampaign(null)}
          width={640}
        >
          <ModalFormError message={error} />
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Ngân sách (₫)" className="sm:col-span-2">
              <Input
                aria-label="Ngân sách chiến dịch cần sửa"
                type="number"
                min={0}
                value={eBudget}
                onChange={(e) => setEBudget(e.target.value)}
                placeholder="50000000"
              />
            </Form.Item>
            <Form.Item label="Bắt đầu">
              <DatePicker
                aria-label="Thời điểm bắt đầu chiến dịch cần sửa"
                showTime
                value={eStartsAt}
                onChange={(value) => setEStartsAt(value)}
                className="w-full"
              />
            </Form.Item>
            <Form.Item label="Kết thúc">
              <DatePicker
                aria-label="Thời điểm kết thúc chiến dịch cần sửa"
                showTime
                value={eEndsAt}
                onChange={(value) => setEEndsAt(value)}
                className="w-full"
              />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <Card
        title="Thống kê hiệu quả chiến dịch"
        extra={
          <Typography.Text type="secondary">
            {loaded ? `${campaigns.length} chiến dịch · mở rộng một dòng để xem chuỗi 30 ngày` : "Đang tải dữ liệu…"}
          </Typography.Text>
        }
      >
        <Table<Campaign>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 1280 }}
          expandable={{
            expandedRowKeys: expandedCampaignId ? [expandedCampaignId] : [],
            onExpand: (expanded, row) => {
              setExpandedCampaignId(expanded ? row.id : null);
              if (expanded && !campaignDetails[row.id]) void loadCampaignDetail(row.id);
            },
            expandedRowRender: (row) => {
              const rowError = statsErrors[row.id];
              if (rowError) {
                return (
                  <Alert
                    type="error"
                    showIcon
                    title="Không tải được thống kê chi tiết chiến dịch."
                    description={rowError}
                    action={
                      <Button size="small" onClick={() => void loadCampaignDetail(row.id)}>
                        Thử lại
                      </Button>
                    }
                  />
                );
              }
              return (
                <CampaignSeriesDetail
                  detail={campaignDetails[row.id]}
                  loading={statsLoadingId === row.id || !campaignDetails[row.id]}
                />
              );
            },
            rowExpandable: () => true,
          }}
          locale={{
            emptyText: emptyFor(
              "chiến dịch",
              "Chưa có chiến dịch",
              "Tạo chiến dịch ở bảng bên trên để xem phễu, hiệu suất chi tiêu và lượt dùng mã giảm giá chi tiết.",
            ),
          }}
          columns={campaignStatsColumns}
          dataSource={campaigns}
        />
      </Card>

      <Card
        title="Mã giảm giá"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded
                ? sectionFailed("mã giảm giá")
                  ? "Không tải được danh sách"
                  : `${coupons.length} mã giảm giá`
                : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(""); setShowCouponForm(true); }}>
              Tạo mới
            </Button>
          </Space>
        }
      >
        <Table<Coupon>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 860 }}
          locale={{
            emptyText: emptyFor(
              "mã giảm giá",
              "Chưa có mã giảm giá",
              "Nhấn “Tạo mới” ở góc trên bên phải để tạo mã giảm giá đầu tiên.",
            ),
          }}
          columns={couponColumns}
          dataSource={coupons}
        />
        <Modal
          open={showCouponForm}
          title="Tạo mới mã giảm giá"
          okText="Tạo mã giảm giá"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createCoupon()}
          onCancel={() => setShowCouponForm(false)}
          width={720}
        >
          <ModalFormError message={error} />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Điền thông tin rồi nhấn “Tạo mã giảm giá” — form sẽ tự reset sau khi tạo.
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Mã giảm giá">
              <Input aria-label="Mã giảm giá" value={pCode} onChange={(e) => setPCode(e.target.value.toUpperCase())} placeholder="HE10" />
            </Form.Item>
            <Form.Item label="Tên mã giảm giá">
              <Input aria-label="Tên mã giảm giá" value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Giảm 10% mùa hè" />
            </Form.Item>
            <Form.Item label="Loại giảm giá">
              <Select
                aria-label="Loại mã giảm giá"
                value={pType}
                onChange={(value) => setPType(value)}
                options={COUPON_TYPES.map((t) => ({ label: enumLabel(COUPON_TYPE_LABELS, t), value: t }))}
              />
            </Form.Item>
            <Form.Item
              label={pType === "PERCENTAGE" ? "Giá trị (%)" : "Giá trị (₫)"}
              extra={
                pType === "PERCENTAGE"
                  ? "Nhập theo phần trăm, ví dụ 10 = giảm 10% (tối đa 50%)."
                  : "Số tiền giảm cố định bằng đồng (₫)."
              }
            >
              <Input
                aria-label="Giá trị mã giảm giá"
                type="number"
                min={0}
                step={pType === "PERCENTAGE" ? "0.01" : "1"}
                value={pValue}
                onChange={(e) => setPValue(e.target.value)}
                placeholder={pType === "PERCENTAGE" ? "10" : "1000000"}
              />
            </Form.Item>
            <Form.Item label="Giảm tối đa (₫)">
              <Input
                aria-label="Mức giảm tối đa của mã giảm giá"
                type="number"
                min={0}
                value={pMaxDiscount}
                onChange={(e) => setPMaxDiscount(e.target.value)}
                placeholder="Không bắt buộc"
              />
            </Form.Item>
            <Form.Item label="Đơn hàng tối thiểu (₫)">
              <Input
                aria-label="Giá trị đơn hàng tối thiểu của mã giảm giá"
                type="number"
                min={0}
                value={pMinOrder}
                onChange={(e) => setPMinOrder(e.target.value)}
                placeholder="Không bắt buộc"
              />
            </Form.Item>
            <Form.Item label="Bắt đầu">
              <DatePicker aria-label="Thời điểm bắt đầu mã giảm giá" showTime value={pStartsAt} onChange={(value) => setPStartsAt(value)} className="w-full" />
            </Form.Item>
            <Form.Item label="Kết thúc">
              <DatePicker aria-label="Thời điểm kết thúc mã giảm giá" showTime value={pEndsAt} onChange={(value) => setPEndsAt(value)} className="w-full" />
            </Form.Item>
            <Form.Item label="Giới hạn lượt dùng">
              <Input
                aria-label="Giới hạn tổng lượt dùng mã giảm giá"
                type="number"
                min={1}
                value={pUsageLimit}
                onChange={(e) => setPUsageLimit(e.target.value)}
                placeholder="Không bắt buộc"
              />
            </Form.Item>
            <Form.Item label="Giới hạn mỗi người">
              <Input aria-label="Giới hạn lượt dùng mỗi người" type="number" min={1} value={pPerUserLimit} onChange={(e) => setPPerUserLimit(e.target.value)} />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <AdminLegacyDarkSurface>
        <PromotionsSection />
      </AdminLegacyDarkSurface>

      <Card
        title="Bản tin"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded
                ? sectionFailed("tổng quan")
                  ? "Không tải được số liệu tổng quan"
                  : `${overview?.newsletter?.subscribers ?? 0} người đăng ký · ${filteredSubscribers.length}/${subscribers.length} bản ghi`
                : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Select
              aria-label="Lọc trạng thái người đăng ký bản tin"
              value={subscriberFilter}
              onChange={(value: "ALL" | "SUBSCRIBED" | "UNSUBSCRIBED") => setSubscriberFilter(value)}
              style={{ width: 170 }}
              options={[
                { value: "ALL", label: "Tất cả trạng thái" },
                { value: "SUBSCRIBED", label: "Đang đăng ký" },
                { value: "UNSUBSCRIBED", label: "Đã hủy" },
              ]}
            />
          </Space>
        }
      >
        <Table<Subscriber>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 820 }}
          locale={{
            emptyText: sectionFailed("bản tin") ? (
              <TableEmpty title="Không tải được dữ liệu" hint="Nhấn “Thử lại” ở thông báo phía trên." />
            ) : (
              <TableEmpty
                title={subscriberFilter === "ALL" ? "Chưa có người đăng ký" : "Không có bản ghi phù hợp"}
                hint={
                  subscriberFilter === "ALL"
                    ? "Thư điện tử khách đăng ký nhận bản tin từ trang chủ sẽ xuất hiện tại đây."
                    : "Đổi bộ lọc trạng thái để xem các bản ghi khác."
                }
              />
            ),
          }}
          columns={subscriberColumns}
          dataSource={filteredSubscribers}
        />
      </Card>

      <Card
        title="Biểu ngữ cửa hàng"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded
                ? sectionFailed("biểu ngữ")
                  ? "Không tải được danh sách"
                  : `${banners.length} biểu ngữ`
                : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openBanner()}>
              Tạo biểu ngữ
            </Button>
          </Space>
        }
      >
        <Table<BannerRow>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 880 }}
          locale={{
            emptyText: emptyFor(
              "biểu ngữ",
              "Chưa có biểu ngữ",
              "Nhấn “Tạo biểu ngữ” để thêm biểu ngữ lên cửa hàng.",
            ),
          }}
          dataSource={banners}
          columns={[
            { title: "Tiêu đề", dataIndex: "title" },
            {
              title: "Vị trí",
              dataIndex: "placement",
              render: (value: string) => BANNER_PLACEMENTS.find((item) => item.value === value)?.label ?? value,
            },
            { title: "Ưu tiên", dataIndex: "priority" },
            { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
            {
              title: "Khung giờ",
              render: (_, row) =>
                row.startsAt || row.endsAt
                  ? `${row.startsAt ? new Date(row.startsAt).toLocaleString("vi-VN") : "—"} → ${row.endsAt ? new Date(row.endsAt).toLocaleString("vi-VN") : "—"}`
                  : "—",
            },
            {
              title: "Thao tác",
              render: (_, row) => (
                <Space wrap size={8}>
                  <Button size="small" onClick={() => openBanner(row)} disabled={busyId === row.id}>
                    Sửa
                  </Button>
                  {row.status === "HIDDEN" ? (
                    <Button size="small" type="primary" loading={busyId === row.id} onClick={() => setBannerVisibility(row, "ACTIVE")}>
                      Hiện
                    </Button>
                  ) : (
                    <Popconfirm title="Ẩn biểu ngữ này?" okText="Ẩn" cancelText="Hủy" onConfirm={() => setBannerVisibility(row, "HIDDEN")}>
                      <Button size="small" danger loading={busyId === row.id}>
                        Ẩn
                      </Button>
                    </Popconfirm>
                  )}
                </Space>
              ),
            },
          ]}
        />
        <Modal
          open={showBannerForm}
          title={bannerId ? "Sửa biểu ngữ" : "Tạo biểu ngữ"}
          onCancel={() => setShowBannerForm(false)}
          onOk={() => void saveBanner()}
          confirmLoading={busy}
          okText={bannerId ? "Lưu" : "Tạo"}
          cancelText="Hủy"
        >
          <ModalFormError message={error} />
          <Form layout="vertical">
            <Form.Item label="Tiêu đề" required>
              <Input aria-label="Tiêu đề biểu ngữ" value={bTitle} onChange={(e) => setBTitle(e.target.value)} />
            </Form.Item>
            <Form.Item label="Phụ đề">
              <Input aria-label="Phụ đề biểu ngữ" value={bSubtitle} onChange={(e) => setBSubtitle(e.target.value)} />
            </Form.Item>
            <Form.Item label="Ảnh" required>
              <Input aria-label="Ảnh biểu ngữ" value={bImage} onChange={(e) => setBImage(e.target.value)} />
            </Form.Item>
            <Form.Item label="Liên kết">
              <Input aria-label="Liên kết biểu ngữ" value={bLink} onChange={(e) => setBLink(e.target.value)} />
            </Form.Item>
            <Form.Item label="Vị trí">
              <Select aria-label="Vị trí biểu ngữ" value={bPlacement} onChange={setBPlacement} options={BANNER_PLACEMENTS} />
            </Form.Item>
            <Form.Item label="Ưu tiên">
              <Input
                type="number"
                min={0}
                max={10000}
                aria-label="Độ ưu tiên biểu ngữ"
                value={bPriority}
                onChange={(e) => setBPriority(e.target.value)}
              />
            </Form.Item>
            <Form.Item label="Bắt đầu">
              <Input type="datetime-local" aria-label="Bắt đầu hiển thị biểu ngữ" value={bStartsAt} onChange={(e) => setBStartsAt(e.target.value)} />
            </Form.Item>
            <Form.Item label="Kết thúc">
              <Input type="datetime-local" aria-label="Kết thúc hiển thị biểu ngữ" value={bEndsAt} onChange={(e) => setBEndsAt(e.target.value)} />
            </Form.Item>
          </Form>
        </Modal>
      </Card>
    </div>
  );
}
