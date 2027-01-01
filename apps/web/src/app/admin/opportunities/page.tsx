"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, App, Button, Card, Input, Modal, Segmented, Select, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { DonutChart, KpiCard, RankingBar } from "@/components/admin/AdminStatCharts";
import { CHART_COLORS, chartColor, formatPercentVi, safePercent, toChartNumber } from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd, shortDateTimeVi, sumVndStrings } from "@/lib/admin-finance-insights";

type OpportunityType = "QUOTE_EXPIRING" | "TEST_DRIVE_FOLLOW_UP" | "AT_RISK_CUSTOMER";
type FilterType = "ALL" | OpportunityType;
type RfmSegment = "CHAMPIONS" | "LOYAL" | "NEW" | "AT_RISK" | "HIBERNATING" | "PROMISING" | "NO_ORDERS";

type SuggestedCoupon = {
  code: string;
  name: string;
  discountType: string;
  discountValueVnd: string;
  minOrderVnd: string;
  maxDiscountVnd: string | null;
  endsAt: string;
  reason: string;
};

type Opportunity = {
  id: string;
  type: OpportunityType;
  customerId: string;
  customerName: string;
  maskedEmail: string;
  reason: string;
  actionLabel: string;
  valueVnd: string | null;
  totalSpendVnd?: string | null;
  modelName: string | null;
  dealerName: string | null;
  quoteId: string | null;
  bookingId: string | null;
  bookingDate: string | null;
  expiresAt: string | null;
  lastOrderAt: string | null;
  rfmSegment?: RfmSegment | string | null;
  rfmLabel?: string | null;
  suggestedCoupon?: SuggestedCoupon | null;
};

type OpportunitiesResponse = {
  summary: {
    total: number;
    byType: Record<OpportunityType, number>;
  };
  data: Opportunity[];
};

type ActiveCoupon = {
  code: string;
  name: string;
  discountType: string;
  discountValueVnd: string;
  minOrderVnd: string;
  maxDiscountVnd: string | null;
  endsAt: string;
};

type CouponsResponse = { data: ActiveCoupon[] };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const CONTROL_CLASS = "min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]";
const NO_COUPON = "__NO_COUPON__";

const TYPE_LABEL: Record<OpportunityType, string> = {
  QUOTE_EXPIRING: "Báo giá sắp hết hạn",
  TEST_DRIVE_FOLLOW_UP: "Lái thử chưa chốt",
  AT_RISK_CUSTOMER: "Khách quay lại",
};

const TYPE_TONE: Record<OpportunityType, string> = {
  QUOTE_EXPIRING: "PENDING_DEPOSIT",
  TEST_DRIVE_FOLLOW_UP: "CONFIRMED",
  AT_RISK_CUSTOMER: "ACTIVE",
};

const RFM_LABELS: Record<RfmSegment, string> = {
  CHAMPIONS: "Khách hàng vàng",
  LOYAL: "Trung thành",
  NEW: "Mới mua",
  AT_RISK: "Có nguy cơ rời bỏ",
  HIBERNATING: "Tạm ngưng",
  PROMISING: "Tiềm năng",
  NO_ORDERS: "Chưa mua hàng",
};

const RFM_TONE: Record<RfmSegment, string> = {
  CHAMPIONS: "ACTIVE",
  LOYAL: "CONVERTED",
  NEW: "CONFIRMED",
  PROMISING: "PUBLISHED",
  AT_RISK: "PENDING_DEPOSIT",
  HIBERNATING: "PAUSED",
  NO_ORDERS: "INACTIVE",
};

const TYPE_COLORS: Record<OpportunityType, string> = {
  QUOTE_EXPIRING: CHART_COLORS.amber,
  TEST_DRIVE_FOLLOW_UP: CHART_COLORS.blue,
  AT_RISK_CUSTOMER: CHART_COLORS.rose,
};

const RFM_COLORS: Record<RfmSegment, string> = {
  CHAMPIONS: CHART_COLORS.green,
  LOYAL: CHART_COLORS.cyan,
  NEW: CHART_COLORS.blue,
  PROMISING: CHART_COLORS.purple,
  AT_RISK: CHART_COLORS.amber,
  HIBERNATING: CHART_COLORS.rose,
  NO_ORDERS: CHART_COLORS.slate,
};

function rfmLabelVi(row: Opportunity): string | null {
  const fromApi = typeof row.rfmLabel === "string" ? row.rfmLabel.trim() : "";
  if (fromApi) return fromApi;
  const segment = row.rfmSegment;
  if (!segment) return null;
  return RFM_LABELS[segment as RfmSegment] ?? segment;
}

function rfmTone(row: Opportunity): string {
  const segment = row.rfmSegment;
  if (!segment) return "PAUSED";
  return RFM_TONE[segment as RfmSegment] ?? "PAUSED";
}

const TYPE_OPTIONS: Array<{ label: string; value: FilterType }> = [
  { label: "Tất cả", value: "ALL" },
  { label: TYPE_LABEL.QUOTE_EXPIRING, value: "QUOTE_EXPIRING" },
  { label: TYPE_LABEL.TEST_DRIVE_FOLLOW_UP, value: "TEST_DRIVE_FOLLOW_UP" },
  { label: TYPE_LABEL.AT_RISK_CUSTOMER, value: "AT_RISK_CUSTOMER" },
];

const DAY_OPTIONS = [
  { value: "7", label: "7 ngày" },
  { value: "30", label: "30 ngày" },
  { value: "60", label: "60 ngày" },
  { value: "90", label: "90 ngày" },
  { value: "180", label: "180 ngày" },
];

function couponLabel(coupon: ActiveCoupon): string {
  let discount: string;
  if (coupon.discountType === "PERCENTAGE") {
    const bps = Number(coupon.discountValueVnd);
    discount = Number.isFinite(bps)
      ? `${(bps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`
      : coupon.discountValueVnd;
  } else {
    discount = formatVnd(coupon.discountValueVnd);
  }
  const minOrder = coupon.minOrderVnd && coupon.minOrderVnd !== "0" ? ` · đơn từ ${formatVnd(coupon.minOrderVnd)}` : "";
  return `${coupon.code} — ${coupon.name} · giảm ${discount}${minOrder} · HSD ${shortDateTimeVi(coupon.endsAt)}`;
}

function timeLabel(row: Opportunity): string | null {
  if (row.expiresAt) return `Hết hạn ${shortDateTimeVi(row.expiresAt)}`;
  if (row.bookingDate) return `Lái thử ${shortDateTimeVi(row.bookingDate)}`;
  if (row.lastOrderAt) return `Đơn gần nhất ${shortDateTimeVi(row.lastOrderAt)}`;
  return null;
}

export default function AdminOpportunitiesPage() {
  const { message: toast } = App.useApp();
  const [typeFilter, setTypeFilter] = useState<FilterType>("ALL");
  const [days, setDays] = useState("30");
  const [data, setData] = useState<OpportunitiesResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [coupons, setCoupons] = useState<ActiveCoupon[]>([]);
  const [couponsLoaded, setCouponsLoaded] = useState(false);
  const [couponsLoading, setCouponsLoading] = useState(false);
  const [couponsError, setCouponsError] = useState("");

  const [offerTarget, setOfferTarget] = useState<Opportunity | null>(null);
  const [couponCode, setCouponCode] = useState(NO_COUPON);
  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendingUserId, setSendingUserId] = useState("");
  const [sendError, setSendError] = useState("");
  const [success, setSuccess] = useState("");

  const loadSeqRef = useRef(0);
  const couponsSeqRef = useRef(0);
  const couponTouchedRef = useRef(false);

  const loadOpportunities = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ type: typeFilter, days, limit: "100" });
      const result = await apiFetch<OpportunitiesResponse>(`/admin/crm/opportunities?${params.toString()}`, {
        token: token(),
      });
      if (seq !== loadSeqRef.current) return;
      setData(result);
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      setData(null);
      setError(apiErrorMessageVi(e));
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
        setLoaded(true);
      }
    }
  }, [typeFilter, days]);

  const loadCoupons = useCallback(async () => {
    const seq = ++couponsSeqRef.current;
    setCouponsLoading(true);
    setCouponsError("");
    try {
      const result = await apiFetch<CouponsResponse>("/admin/crm/coupons", { token: token() });
      if (seq !== couponsSeqRef.current) return;
      setCoupons(result?.data ?? []);
    } catch (e) {
      if (seq !== couponsSeqRef.current) return;
      setCouponsError(apiErrorMessageVi(e));
    } finally {
      if (seq === couponsSeqRef.current) {
        setCouponsLoading(false);
        setCouponsLoaded(true);
      }
    }
  }, []);

  useEffect(() => {
    void loadOpportunities();
  }, [loadOpportunities]);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  function openOffer(row: Opportunity) {
    const suggestedCode = row.suggestedCoupon?.code;
    const preselected =
      suggestedCode && coupons.some((coupon) => coupon.code === suggestedCode) ? suggestedCode : NO_COUPON;
    couponTouchedRef.current = false;
    setOfferTarget(row);
    setCouponCode(preselected);
    setMessageText("");
    setSendError("");
    setSuccess("");
  }

  function handleCouponChange(value: string) {
    couponTouchedRef.current = true;
    setCouponCode(value);
  }

  const offerSuggestion = offerTarget?.suggestedCoupon ?? null;
  const offerSuggestionAvailable =
    !!offerSuggestion?.code && coupons.some((coupon) => coupon.code === offerSuggestion.code);
  const offerRfmLabel = offerTarget ? rfmLabelVi(offerTarget) : null;
  const couponsSettled = couponsLoaded && !couponsLoading;

  // If the modal opens before coupons finish loading (or while retrying), apply the
  // suggestion once the list settles, unless the admin already changed the select.
  useEffect(() => {
    if (!offerTarget || couponTouchedRef.current) return;
    const suggestedCode = offerTarget.suggestedCoupon?.code;
    if (suggestedCode && coupons.some((coupon) => coupon.code === suggestedCode)) {
      setCouponCode((current) => (current === suggestedCode ? current : suggestedCode));
      return;
    }
    if (couponsLoading) return;
    setCouponCode((current) => (current === NO_COUPON ? current : NO_COUPON));
  }, [offerTarget, coupons, couponsLoading]);

  const trimmedMessage = messageText.trim();
  const messageInvalid = trimmedMessage.length > 0 && (trimmedMessage.length < 3 || trimmedMessage.length > 280);

  async function sendOffer() {
    if (!offerTarget || sending) return;
    if (messageInvalid) {
      setSendError("Lời nhắn cần từ 3 đến 280 ký tự.");
      return;
    }
    const target = offerTarget;
    setSending(true);
    setSendingUserId(target.customerId);
    setSendError("");
    const body: { couponCode?: string; message?: string } = {};
    if (couponCode !== NO_COUPON) body.couponCode = couponCode;
    if (trimmedMessage) body.message = trimmedMessage;
    try {
      await apiFetch<{ notificationId: string; userId: string; couponCode: string | null }>(
        `/admin/crm/opportunities/${encodeURIComponent(target.customerId)}/offer`,
        { method: "POST", token: token(), body: JSON.stringify(body) },
      );
      const notice = `Đã gửi ưu đãi cho ${target.customerName}.`;
      setSuccess(notice);
      toast.success(notice);
      setOfferTarget(null);
      setCouponCode(NO_COUPON);
      setMessageText("");
      await loadOpportunities();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setSendError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
      setSendingUserId("");
    }
  }

  const columns: TableProps<Opportunity>["columns"] = [
    {
      title: "Khách hàng",
      dataIndex: "customerName",
      render: (_value, row) => {
        const segmentLabel = rfmLabelVi(row);
        return (
          <div className="min-w-[160px]">
            <div className="font-semibold">{row.customerName}</div>
            <div className="text-xs opacity-70">{row.maskedEmail}</div>
            {segmentLabel ? (
              <div className="mt-1">
                <StatusDotChip status={rfmTone(row)} label={segmentLabel} />
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "Loại",
      dataIndex: "type",
      render: (value: OpportunityType) => (
        <StatusDotChip status={TYPE_TONE[value]} label={TYPE_LABEL[value] ?? value} />
      ),
    },
    {
      title: "Lý do & tín hiệu",
      dataIndex: "reason",
      render: (_value, row) => {
        const timeline = timeLabel(row);
        const context = [row.modelName, row.dealerName].filter(Boolean).join(" · ");
        const suggestion = row.suggestedCoupon;
        return (
          <div className="min-w-[260px]">
            <div>{row.reason}</div>
            {context ? <div className="mt-1 text-xs opacity-70">{context}</div> : null}
            {timeline ? <div className="mt-1 text-xs opacity-70">{timeline}</div> : null}
            {suggestion?.code ? (
              <div className="mt-1 text-xs">
                <span className="font-semibold">Gợi ý: {suggestion.code}</span>
                {suggestion.reason ? <span className="opacity-70"> — {suggestion.reason}</span> : null}
              </div>
            ) : row.rfmSegment ? (
              <div className="mt-1 text-xs opacity-70">Chưa có mã gợi ý</div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "Giá trị",
      dataIndex: "valueVnd",
      align: "right",
      render: (value: string | null) => (
        <span className="whitespace-nowrap tabular-nums font-semibold">{value ? formatVnd(value) : "—"}</span>
      ),
    },
    {
      title: "Thao tác",
      key: "action",
      width: 160,
      render: (_value, row) => (
        <Button
          type="primary"
          className={CONTROL_CLASS}
          style={{ minHeight: 44 }}
          loading={sending && sendingUserId === row.customerId}
          disabled={sending && sendingUserId !== row.customerId}
          title={row.actionLabel}
          aria-label={`Gửi ưu đãi cho ${row.customerName}: ${row.actionLabel}`}
          onClick={() => openOffer(row)}
        >
          Gửi ưu đãi
        </Button>
      ),
    },
  ];

  const summary = data?.summary;
  const byType = summary?.byType ?? { QUOTE_EXPIRING: 0, TEST_DRIVE_FOLLOW_UP: 0, AT_RISK_CUSTOMER: 0 };

  const opportunities = data?.data ?? [];
  const totalOpportunityValue = sumVndStrings(opportunities.map((row) => row.valueVnd));
  const valueByType: Record<OpportunityType, string> = {
    QUOTE_EXPIRING: sumVndStrings(
      opportunities.filter((row) => row.type === "QUOTE_EXPIRING").map((row) => row.valueVnd),
    ),
    TEST_DRIVE_FOLLOW_UP: sumVndStrings(
      opportunities.filter((row) => row.type === "TEST_DRIVE_FOLLOW_UP").map((row) => row.valueVnd),
    ),
    AT_RISK_CUSTOMER: sumVndStrings(
      opportunities.filter((row) => row.type === "AT_RISK_CUSTOMER").map((row) => row.valueVnd),
    ),
  };
  const suggestedCount = opportunities.filter((row) => Boolean(row.suggestedCoupon?.code)).length;

  const typeDonut = (Object.keys(TYPE_LABEL) as OpportunityType[])
    .map((type, index) => ({
      label: TYPE_LABEL[type],
      value: Math.max(0, byType[type] ?? 0),
      color: TYPE_COLORS[type] ?? chartColor(index),
      formatted: `${formatCount(byType[type] ?? 0)} cơ hội`,
    }))
    .filter((entry) => entry.value > 0);
  const typeValueRanking = (Object.keys(TYPE_LABEL) as OpportunityType[])
    .filter((type) => (byType[type] ?? 0) > 0)
    .map((type) => {
      const count = Math.max(0, byType[type] ?? 0);
      const valueVnd = valueByType[type];
      const numeric = Math.max(0, toChartNumber(valueVnd));
      return {
        label: TYPE_LABEL[type],
        value: numeric,
        formatted: numeric > 0 ? formatVnd(valueVnd) : "Chưa có giá trị",
        secondary: `${formatCount(count)} cơ hội · ${formatPercentVi(safePercent(count, summary?.total ?? 0, 1))} tổng`,
        color: TYPE_COLORS[type],
      };
    })
    .sort((left, right) => right.value - left.value);

  const rfmGroups = new Map<string, { label: string; count: number }>();
  for (const row of opportunities) {
    const key = row.rfmSegment ?? "UNKNOWN";
    const current = rfmGroups.get(key);
    if (current) current.count += 1;
    else rfmGroups.set(key, { label: rfmLabelVi(row) ?? "Chưa phân khúc", count: 1 });
  }
  const rfmDonut = [...rfmGroups.entries()]
    .map(([key, group], index) => ({
      label: group.label,
      value: group.count,
      color: RFM_COLORS[key as RfmSegment] ?? chartColor(index),
      formatted: `${formatCount(group.count)} khách`,
    }))
    .filter((entry) => entry.value > 0);

  const couponMap = new Map<string, { code: string; name: string; count: number; reason: string }>();
  for (const row of opportunities) {
    const coupon = row.suggestedCoupon;
    if (!coupon?.code) continue;
    const current = couponMap.get(coupon.code);
    if (current) {
      current.count += 1;
    } else {
      couponMap.set(coupon.code, {
        code: coupon.code,
        name: coupon.name ?? "",
        count: 1,
        reason: coupon.reason ?? "",
      });
    }
  }
  const couponRanking = [...couponMap.values()]
    .sort((left, right) => right.count - left.count || left.code.localeCompare(right.code))
    .map((item) => ({
      label: item.name ? `${item.code} — ${item.name}` : item.code,
      value: item.count,
      formatted: `${formatCount(item.count)} gợi ý`,
      secondary: item.reason || "Chưa có lý do gợi ý",
    }));

  const typeFilterLabel = typeFilter === "ALL" ? "Tất cả loại cơ hội" : (TYPE_LABEL[typeFilter] ?? typeFilter);
  const aiContext = `Cửa sổ ${days} ngày · ${typeFilterLabel} · ${
    summary ? formatCount(summary.total) : "đang tải"
  } cơ hội`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc cơ hội hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Cơ hội chuyển đổi nào nên ưu tiên xử lý trước?",
    "Khách hàng phân khúc RFM nào nên nhận ưu đãi giữ chân?",
    "Mã giảm giá gợi ý nào phù hợp cho từng nhóm khách?",
    "Báo giá sắp hết hạn nên được chốt bằng cách nào?",
    "Khách lái thử chưa chốt đang bị bỏ lỡ ở đâu?",
    "Chiến dịch win-back khách quay lại nên triển khai ra sao?",
  ];

  return (
    <div className="space-y-6">
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Cơ hội chuyển đổi
      </Typography.Title>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Cơ hội chuyển đổi"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về cơ hội báo giá, lái thử, phân khúc RFM hoặc mã giảm giá nên gửi…"
      />

      {success ? (
        <Alert type="success" showIcon title={success} closable onClose={() => setSuccess("")} />
      ) : null}

      {error ? (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button className={CONTROL_CLASS} style={{ minHeight: 44 }} onClick={() => void loadOpportunities()}>
              Thử lại
            </Button>
          }
        />
      ) : null}

      {!loaded ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            {Array.from({ length: 6 }, (_, index) => (
              <Card key={index} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </div>
      ) : data && summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-label="Tóm tắt cơ hội chuyển đổi">
            <KpiCard
              title="Tổng cơ hội"
              value={formatCount(summary.total)}
              meta="Tối đa 100 cơ hội ưu tiên nhất"
            />
            <KpiCard
              title="Báo giá sắp hết hạn"
              value={formatCount(byType.QUOTE_EXPIRING)}
              meta="Trong 7 ngày tới"
            />
            <KpiCard
              title="Lái thử chưa chốt"
              value={formatCount(byType.TEST_DRIVE_FOLLOW_UP)}
              meta={`${days} ngày gần nhất`}
            />
            <KpiCard
              title="Khách quay lại"
              value={formatCount(byType.AT_RISK_CUSTOMER)}
              meta="Chưa mua lại 120 ngày"
            />
            <KpiCard
              title="Giá trị cơ hội"
              value={formatVnd(totalOpportunityValue)}
              meta="Tổng giá trị các cơ hội trong danh sách"
            />
            <KpiCard
              title="Có mã gợi ý"
              value={formatCount(suggestedCount)}
              meta={
                summary.total > 0
                  ? `${formatPercentVi(safePercent(suggestedCount, summary.total, 1))} cơ hội có gợi ý`
                  : "Chưa có cơ hội"
              }
            />
          </section>

          <section className="grid gap-4 lg:grid-cols-2" aria-label="Phân tích cơ hội chuyển đổi">
            <Card title="Cơ cấu cơ hội theo loại" size="small">
              <DonutChart
                title="Cơ cấu cơ hội theo loại"
                ariaLabel="Phân bố cơ hội chuyển đổi theo loại cơ hội"
                data={typeDonut}
                centerLabel="Cơ hội"
                totalFormatted={`${formatCount(summary.total)} cơ hội`}
                formatValue={(value) => `${formatCount(value)} cơ hội`}
                emptyTitle="Chưa có cơ hội chuyển đổi"
                emptyHint="Báo giá sắp hết hạn, lái thử chưa chốt và khách quay lại sẽ được phân bổ theo loại."
              />
            </Card>
            <Card title="Giá trị cơ hội theo loại" size="small">
              <RankingBar
                title="Giá trị cơ hội theo loại"
                ariaLabel="Tổng giá trị cơ hội chuyển đổi theo loại cơ hội"
                items={typeValueRanking}
                formatValue={(value) => formatVnd(value)}
                showShare={false}
                emptyTitle="Chưa có giá trị cơ hội"
                emptyHint="Báo giá sắp hết hạn và khách quay lại có giá trị VND; lái thử chưa chốt chưa gắn giá trị."
              />
            </Card>
            <Card title="Phân khúc RFM của khách có cơ hội" size="small">
              <DonutChart
                title="Phân khúc RFM của khách có cơ hội"
                ariaLabel="Phân bố khách hàng có cơ hội chuyển đổi theo phân khúc RFM"
                data={rfmDonut}
                centerLabel="Khách"
                totalFormatted={`${formatCount(summary.total)} khách`}
                formatValue={(value) => `${formatCount(value)} khách`}
                emptyTitle="Chưa có phân khúc RFM"
                emptyHint="Phân khúc RFM được API tính cho các khách hàng có cơ hội trong danh sách."
              />
            </Card>
            <Card title="Mã giảm giá được gợi ý nhiều nhất" size="small">
              <RankingBar
                title="Mã giảm giá được gợi ý nhiều nhất"
                ariaLabel="Xếp hạng mã giảm giá được gợi ý cho khách hàng có cơ hội"
                items={couponRanking}
                formatValue={(value) => `${formatCount(value)} gợi ý`}
                maxItems={8}
                emptyTitle="Chưa có mã giảm giá gợi ý"
                emptyHint="Mã gợi ý xuất hiện khi API tìm được mã đang hoạt động phù hợp với phân khúc RFM."
              />
              {couponsError ? (
                <p className="mt-2 text-[11px] text-[#8a919e]">
                  Không tải được danh sách mã đang hoạt động; gợi ý trong bảng vẫn lấy từ API cơ hội.
                </p>
              ) : null}
            </Card>
          </section>

          <Card
            title="Danh sách cơ hội"
            extra={
              <Space wrap>
                <Segmented
                  aria-label="Lọc loại cơ hội"
                  value={typeFilter}
                  onChange={(value) => setTypeFilter(value as FilterType)}
                  options={TYPE_OPTIONS}
                  className={CONTROL_CLASS}
                />
                <Select<string>
                  aria-label="Khoảng thời gian (ngày)"
                  value={days}
                  onChange={(value) => setDays(value)}
                  options={DAY_OPTIONS}
                  className={CONTROL_CLASS}
                  style={{ minWidth: 130, minHeight: 44 }}
                />
                <Button
                  className={CONTROL_CLASS}
                  style={{ minHeight: 44 }}
                  icon={<ReloadOutlined />}
                  loading={loading}
                  onClick={() => void loadOpportunities()}
                  aria-label="Tải lại danh sách cơ hội"
                >
                  Tải lại
                </Button>
              </Space>
            }
          >
            <Table<Opportunity>
              size="middle"
              rowKey="id"
              loading={loading}
              columns={columns}
              dataSource={data.data}
              scroll={{ x: 1100 }}
              pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title={typeFilter === "ALL" ? "Chưa có cơ hội chuyển đổi" : "Không có cơ hội thuộc loại này"}
                    hint={
                      typeFilter === "ALL"
                        ? "Báo giá sắp hết hạn, lái thử đã hoàn tất và khách chưa quay lại sẽ xuất hiện tại đây."
                        : "Đổi bộ lọc hoặc khoảng thời gian để xem các cơ hội khác."
                    }
                  />
                ),
              }}
            />
          </Card>
        </>
      ) : (
        <Card>
          <TableEmpty title="Không tải được danh sách cơ hội" hint="Nhấn “Thử lại” ở thông báo lỗi phía trên." />
        </Card>
      )}

      <Modal
        open={!!offerTarget}
        title={offerTarget ? `Gửi ưu đãi cho ${offerTarget.customerName}` : "Gửi ưu đãi"}
        okText="Gửi ưu đãi"
        cancelText="Hủy"
        confirmLoading={sending}
        okButtonProps={{ disabled: messageInvalid, className: CONTROL_CLASS, style: { minHeight: 44 } }}
        cancelButtonProps={{ disabled: sending, className: CONTROL_CLASS, style: { minHeight: 44 } }}
        onOk={() => void sendOffer()}
        onCancel={() => {
          if (sending) return;
          setOfferTarget(null);
          setSendError("");
        }}
      >
        {offerTarget ? (
          <div className="space-y-4">
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              {offerTarget.customerName} · {offerTarget.maskedEmail} — {offerTarget.reason}
            </Typography.Paragraph>

            {sendError ? <Alert type="error" showIcon title={sendError} /> : null}

            {offerSuggestion ? (
              <div
                role="note"
                aria-label="Gợi ý mã giảm giá theo RFM"
                className="rounded-md border border-white/10 bg-white/[0.04] p-3 text-sm"
              >
                <div className="font-medium">Gợi ý theo RFM: {offerRfmLabel ?? "Chưa phân khúc"}</div>
                <div className="mt-1">
                  <span className="font-semibold">{offerSuggestion.code}</span>
                  {offerSuggestion.name ? <span> — {offerSuggestion.name}</span> : null}
                </div>
                {offerSuggestion.reason ? (
                  <div className="mt-1 text-xs opacity-70">{offerSuggestion.reason}</div>
                ) : null}
                {!couponsSettled ? (
                  <div className="mt-1 text-xs opacity-70" role="status">
                    Đang tải danh sách mã giảm giá để kiểm tra mã gợi ý…
                  </div>
                ) : offerSuggestionAvailable ? (
                  couponCode === offerSuggestion.code ? (
                    <div className="mt-1 text-xs opacity-70">Đã chọn sẵn mã gợi ý; có thể đổi hoặc bỏ chọn.</div>
                  ) : null
                ) : couponsError ? (
                  <div className="mt-1 text-xs">
                    Chưa tải được danh sách mã giảm giá nên không tự chọn mã gợi ý. Thử lại hoặc chọn mã khác.
                  </div>
                ) : (
                  <div className="mt-1 text-xs">
                    Mã gợi ý không có trong danh sách mã giảm giá đang hoạt động; không tự chọn. Chọn mã khác hoặc gửi
                    không kèm mã.
                  </div>
                )}
              </div>
            ) : null}

            <div>
              <label htmlFor="offer-coupon" className="mb-1 block text-sm font-medium">
                Mã giảm giá (không bắt buộc)
              </label>
              <Select<string>
                id="offer-coupon"
                aria-label="Mã giảm giá kèm ưu đãi"
                className={CONTROL_CLASS}
                style={{ width: "100%", minHeight: 44 }}
                value={couponCode}
                loading={couponsLoading}
                onChange={handleCouponChange}
                options={[
                  { value: NO_COUPON, label: "Không kèm mã giảm giá" },
                  ...coupons.map((coupon) => ({ value: coupon.code, label: couponLabel(coupon) })),
                ]}
              />
              {!couponsLoaded && couponsLoading ? (
                <p role="status" className="mt-1 text-xs opacity-70">
                  Đang tải mã giảm giá…
                </p>
              ) : null}
              {couponsError ? (
                <Alert
                  className="mt-2"
                  type="warning"
                  showIcon
                  title={couponsError}
                  action={
                    <Button
                      className={CONTROL_CLASS}
                      style={{ minHeight: 44 }}
                      onClick={() => void loadCoupons()}
                    >
                      Thử lại
                    </Button>
                  }
                />
              ) : null}
            </div>

            <div>
              <label htmlFor="offer-message" className="mb-1 block text-sm font-medium">
                Lời nhắn (không bắt buộc)
              </label>
              <Input.TextArea
                id="offer-message"
                aria-label="Lời nhắn gửi khách hàng"
                aria-describedby="offer-message-count"
                className={CONTROL_CLASS}
                value={messageText}
                maxLength={280}
                showCount
                autoSize={{ minRows: 3, maxRows: 6 }}
                onChange={(event) => setMessageText(event.target.value)}
                placeholder="Vd: Liên hệ tư vấn để giữ ưu đãi cho báo giá của anh/chị."
              />
              <div id="offer-message-count" aria-live="polite" className="mt-1 text-xs opacity-70">
                {messageText.length}/280 ký tự
                {messageInvalid ? " · Lời nhắn cần từ 3 đến 280 ký tự." : ""}
              </div>
            </div>

            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
              Hệ thống gửi một thông báo vào hộp thư của khách hàng và ghi nhật ký thao tác; không tạo hay thay đổi mã giảm giá.
            </Typography.Paragraph>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
