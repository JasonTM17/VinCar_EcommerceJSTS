"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {JourneyDashboard} from "@/components/admin/JourneyDashboard";
import {ExperimentPanel} from "@/components/admin/ExperimentPanel";
import {AdminAiInsightPanel} from "@/components/admin/AdminAiInsightPanel";
import { Alert, App, Button, Card, Segmented, Skeleton, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatVND } from "@/lib/formatters";
import { sumVndStrings } from "@/lib/admin-finance-insights";
import { compactVnd } from "@/components/admin/cockpit/DarkTrendChart";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import {
  AreaChart,
  ChartError,
  DonutChart,
  GroupedBarChart,
  Heatmap,
  KpiCard,
  RankingBar,
  StackedBarChart,
  TrendLineChart,
} from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  CHART_PALETTE,
  bucketLabel,
  formatPercentVi,
  safePercent,
  sumChartNumbers,
  toChartNumber,
} from "@/components/admin/AdminStatChartCore";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d1c2d]";

type Dashboard = {
  orders?: {
    total?: number;
    conversionRate?: number;
    completionRate?: number;
    cancelled?: number;
    byStatus?: Record<string, number>;
  };
  money?: { depositsCollectedVnd?: string | number; refundsPendingVnd?: string | number };
  marketing?: {
    campaignsByStatus?: Record<string, number>;
    couponRedemptions30d?: number;
    couponDiscountVnd30d?: string | number;
    newsletterSubscribers?: number;
    spendVnd30d?: string | number;
    attributedValueVnd30d?: string | number;
    roas30d?: number | null;
  };
  testDrives?: { total?: number; byStatus?: Record<string, number> };
  finance?: { commissionAccruedVnd?: string | number; dealerEarningsVnd?: string | number; pendingPayoutsVnd?: string | number };
};

type SeriesDay = {
  date: string;
  orders: number;
  depositsVnd: string | number;
  revenueVnd?: string | number;
  discountsVnd?: string | number;
  refundsVnd?: string | number;
  refundsCount?: number;
  newCustomers?: number;
  testDrives: number;
  newsletterSubscribes: number;
  marketingEvents: Record<string, number>;
};

type SeriesPreviousPeriod = {
  from?: string;
  to?: string;
  orderCount?: number;
  revenueVnd?: string | number;
  depositsVnd?: string | number;
  newCustomers?: number;
};

type SeriesDeltaPct = {
  orderCount?: number | null;
  revenueVnd?: number | null;
  depositsVnd?: number | null;
  newCustomers?: number | null;
};

type VehicleRow = { modelName: string; modelSlug: string | null; orders: number; revenueVnd: string | number };
type DealerRow = { dealerId: string; orders: number; revenueVnd: string | number };

type SeriesResponse = {
  days?: number;
  from?: string;
  to?: string;
  series?: SeriesDay[];
  previousPeriod?: SeriesPreviousPeriod;
  deltaPct?: SeriesDeltaPct;
  definitions?: Record<string, string>;
  topVehicles?: { byOrders?: VehicleRow[]; byRevenue?: VehicleRow[] };
  dealerLeaderboard?: DealerRow[];
  testDriveFunnel?: {
    requested: number;
    booked: number;
    completed: number;
    cancelled: number;
    bookedToOrder: number;
    conversionRate: number;
  };
  truncated?: boolean;
};

type JourneySourceRow = {
  name: string;
  sessions: number;
  views: number;
  starts: number;
  booked: number;
  bookings: number;
  orders: number;
  paid: number;
  cancellations: number;
  refunds: number;
  immature: number;
};

type JourneyReport = {
  total?: { sessions?: number };
  sources?: JourneySourceRow[];
  updatedAt?: string;
};

type FunnelRow = { key: string; label: string; value: number; color: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const num = (value: number | string | null | undefined) => Number(value ?? 0);
const pct = (value: number | null | undefined) => `${num(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;

const MARKETING_TYPES: Array<[string, string, string]> = [
  ["SENT", "Đã gửi", CHART_COLORS.blue],
  ["OPENED", "Đã mở", CHART_COLORS.cyan],
  ["CLICKED", "Đã bấm", CHART_COLORS.amber],
  ["SUBSCRIBED", "Đăng ký", CHART_COLORS.green],
  ["CONVERTED", "Quy đổi", CHART_COLORS.purple],
  ["SPEND", "Chi tiêu", CHART_COLORS.rose],
];

function buildWeekdayHeatmap(days: SeriesDay[]) {
  const rows = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  const points = days
    .map((day) => {
      const date = new Date(`${day.date}T00:00:00Z`);
      if (Number.isNaN(date.getTime())) return null;
      const weekday = (date.getUTCDay() + 6) % 7;
      const monday = new Date(date.getTime() - weekday * 86_400_000);
      return { monday, weekday, orders: num(day.orders) };
    })
    .filter((point): point is { monday: Date; weekday: number; orders: number } => point !== null);
  if (points.length === 0) return { rows, columns: [] as string[], values: [] as number[][] };
  const firstMonday = Math.min(...points.map((point) => point.monday.getTime()));
  const maxWeek = Math.max(...points.map((point) => Math.floor((point.monday.getTime() - firstMonday) / (7 * 86_400_000))));
  const weekCount = maxWeek + 1;
  const columns = Array.from({ length: weekCount }, (_, weekIndex) => {
    const start = new Date(firstMonday + weekIndex * 7 * 86_400_000);
    return bucketLabel(start.toISOString().slice(0, 10));
  });
  const values = rows.map(() => Array.from({ length: weekCount }, () => 0));
  for (const point of points) {
    const weekIndex = Math.floor((point.monday.getTime() - firstMonday) / (7 * 86_400_000));
    if (values[point.weekday] && values[point.weekday][weekIndex] !== undefined) {
      values[point.weekday][weekIndex] += point.orders;
    }
  }
  return { rows, columns, values };
}

export default function AdminAnalytics() {
  const { message } = App.useApp();
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [series, setSeries] = useState<SeriesResponse | null>(null);
  const [days, setDays] = useState("30");
  const [vehicleTab, setVehicleTab] = useState<"byOrders" | "byRevenue">("byOrders");
  const [error, setError] = useState("");
  const [seriesError, setSeriesError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [seriesLoaded, setSeriesLoaded] = useState(false);
  const [journeyEnabled, setJourneyEnabled] = useState(false);
  const [journeySources, setJourneySources] = useState<JourneySourceRow[] | null>(null);
  const [journeyTotalSessions, setJourneyTotalSessions] = useState(0);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyLoaded, setJourneyLoaded] = useState(false);
  const [journeyError, setJourneyError] = useState("");

  const dashboardSeq = useRef(0);
  const seriesSeq = useRef(0);
  const journeySeq = useRef(0);

  const loadDashboard = useCallback(async () => {
    const seq = ++dashboardSeq.current;
    setError("");
    try {
      const result = await apiFetch<Dashboard>("/admin/analytics", { token: token() });
      if (seq !== dashboardSeq.current) return;
      setDashboard(result);
    } catch (e) {
      if (seq !== dashboardSeq.current) return;
      setDashboard(null);
      setError(apiErrorMessageVi(e));
    } finally {
      if (seq === dashboardSeq.current) setLoaded(true);
    }
  }, []);

  const loadSeries = useCallback(async (windowDays: string) => {
    const seq = ++seriesSeq.current;
    setSeriesError("");
    setSeriesLoaded(false);
    try {
      const result = await apiFetch<SeriesResponse>(`/admin/analytics/series?days=${windowDays}`, { token: token() });
      if (seq !== seriesSeq.current) return;
      setSeries(result);
    } catch (e) {
      if (seq !== seriesSeq.current) return;
      setSeries(null);
      setSeriesError(apiErrorMessageVi(e));
    } finally {
      if (seq === seriesSeq.current) setSeriesLoaded(true);
    }
  }, []);

  const loadJourneySources = useCallback(async (windowDays: string) => {
    const seq = ++journeySeq.current;
    setJourneyLoading(true);
    setJourneyError("");
    try {
      const report = await apiFetch<JourneyReport>(`/admin/analytics/journey?days=${windowDays}`, { token: token() });
      if (seq !== journeySeq.current) return;
      setJourneySources(Array.isArray(report.sources) ? report.sources : []);
      setJourneyTotalSessions(num(report.total?.sessions));
      setJourneyLoaded(true);
    } catch (e) {
      if (seq !== journeySeq.current) return;
      setJourneySources(null);
      setJourneyTotalSessions(0);
      setJourneyError(apiErrorMessageVi(e));
      setJourneyLoaded(true);
    } finally {
      if (seq === journeySeq.current) setJourneyLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    void loadSeries(days);
  }, [days, loadSeries]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<Array<{ key: string; enabled: boolean }>>("/admin/feature-flags", { token: token() })
      .then((rows) => {
        if (!cancelled) {
          setJourneyEnabled(Array.isArray(rows) && rows.some((flag) => flag.key === "funnelDashboard" && flag.enabled));
        }
      })
      .catch(() => {
        if (!cancelled) setJourneyEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    journeySeq.current += 1;
    setJourneySources(null);
    setJourneyTotalSessions(0);
    setJourneyLoaded(false);
    setJourneyError("");
    setJourneyLoading(false);
  }, [days, journeyEnabled]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  useEffect(() => {
    if (seriesError) void message.error(seriesError);
  }, [seriesError, message]);

  const seriesDays = useMemo(() => (Array.isArray(series?.series) ? series!.series! : []), [series]);

  const marketingTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const day of seriesDays) {
      for (const [type, count] of Object.entries(day.marketingEvents ?? {})) {
        totals[type] = (totals[type] ?? 0) + num(count);
      }
    }
    return totals;
  }, [seriesDays]);

  const funnelRows: FunnelRow[] = useMemo(() => {
    const funnel = series?.testDriveFunnel;
    return [
      { key: "requested", label: "Yêu cầu", value: num(funnel?.requested), color: "#fbbf24" },
      { key: "booked", label: "Đã đặt lịch", value: num(funnel?.booked), color: "#3b9dff" },
      { key: "completed", label: "Đã hoàn thành", value: num(funnel?.completed), color: "#34d399" },
      { key: "cancelled", label: "Đã huỷ", value: num(funnel?.cancelled), color: "#ffb4ab" },
    ];
  }, [series]);

  const funnel = series?.testDriveFunnel;
  const funnelTotal = funnelRows.reduce((sum, row) => sum + row.value, 0);
  const requestedToBooked = safePercent(num(funnel?.booked), num(funnel?.requested));
  const bookedToCompleted = safePercent(num(funnel?.completed), num(funnel?.booked));
  const cancellationRate = safePercent(num(funnel?.cancelled), funnelTotal);
  const conversionRate = safePercent(num(funnel?.bookedToOrder), num(funnel?.booked));

  const vehicles = series?.topVehicles?.[vehicleTab] ?? [];
  const dealers = Array.isArray(series?.dealerLeaderboard) ? series!.dealerLeaderboard! : [];

  const seriesOrders = useMemo(() => seriesDays.map((day) => toChartNumber(day.orders)), [seriesDays]);
  const seriesDeposits = useMemo(() => seriesDays.map((day) => toChartNumber(day.depositsVnd)), [seriesDays]);
  const seriesRevenue = useMemo(() => seriesDays.map((day) => toChartNumber(day.revenueVnd)), [seriesDays]);
  const seriesDiscounts = useMemo(() => seriesDays.map((day) => toChartNumber(day.discountsVnd)), [seriesDays]);
  const seriesRefunds = useMemo(() => seriesDays.map((day) => toChartNumber(day.refundsVnd)), [seriesDays]);
  const seriesNewCustomers = useMemo(() => seriesDays.map((day) => toChartNumber(day.newCustomers)), [seriesDays]);
  const seriesTestDrives = useMemo(() => seriesDays.map((day) => toChartNumber(day.testDrives)), [seriesDays]);
  const seriesNewsletter = useMemo(() => seriesDays.map((day) => toChartNumber(day.newsletterSubscribes)), [seriesDays]);
  const seriesDates = useMemo(() => seriesDays.map((day) => day.date), [seriesDays]);
  const periodOrders = sumChartNumbers(seriesOrders);
  const periodDepositsVnd = sumVndStrings(
    seriesDays.map((day) => (typeof day.depositsVnd === "string" ? day.depositsVnd : String(day.depositsVnd ?? 0))),
  );
  const periodRevenueVnd = sumVndStrings(
    seriesDays.map((day) => (typeof day.revenueVnd === "string" ? day.revenueVnd : String(day.revenueVnd ?? 0))),
  );
  const periodDiscountsVnd = sumVndStrings(
    seriesDays.map((day) => (typeof day.discountsVnd === "string" ? day.discountsVnd : String(day.discountsVnd ?? 0))),
  );
  const periodRefundsVnd = sumVndStrings(
    seriesDays.map((day) => (typeof day.refundsVnd === "string" ? day.refundsVnd : String(day.refundsVnd ?? 0))),
  );
  const periodRefundCount = sumChartNumbers(seriesDays.map((day) => toChartNumber(day.refundsCount)));
  const periodNewCustomers = sumChartNumbers(seriesNewCustomers);
  const periodTestDrives = sumChartNumbers(seriesTestDrives);
  const periodNewsletter = sumChartNumbers(seriesNewsletter);
  const orderHeatmap = useMemo(() => buildWeekdayHeatmap(seriesDays), [seriesDays]);

  const marketingSeries = useMemo(
    () =>
      MARKETING_TYPES.map(([type, label, color]) => ({
        label,
        color,
        values: seriesDays.map((day) => num(day.marketingEvents?.[type])),
      })),
    [seriesDays],
  );

  const marketingDonut = useMemo(
    () =>
      MARKETING_TYPES.map(([type, label, color]) => ({
        label,
        color,
        value: marketingTotals[type] ?? 0,
      })).filter((item) => item.value > 0),
    [marketingTotals],
  );

  const campaignRows = useMemo(() => {
    const map = dashboard?.marketing?.campaignsByStatus;
    if (!map || typeof map !== "object") return [];
    return Object.entries(map)
      .map(([status, count]) => ({ status, count: num(count) }))
      .filter((row) => row.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [dashboard]);

  const allTimeCards = dashboard
    ? [
        ["Tổng đơn hàng", num(dashboard.orders?.total).toLocaleString("vi-VN"), "Toàn sàn · mọi thời điểm"],
        ["Tỉ lệ đặt cọc", pct(dashboard.orders?.conversionRate), "Đơn đã qua cọc / tổng đơn"],
        ["Tỉ lệ hoàn tất", dashboard.orders?.completionRate == null ? "—" : pct(dashboard.orders?.completionRate), "Đơn đã giao / tổng đơn"],
        ["Đơn đã huỷ", num(dashboard.orders?.cancelled).toLocaleString("vi-VN"), "Toàn sàn · mọi thời điểm"],
        ["Tiền cọc đã thu", formatVND(dashboard.money?.depositsCollectedVnd), "Thanh toán thành công"],
        ["Hoàn tiền đang chờ", formatVND(dashboard.money?.refundsPendingVnd), "Yêu cầu chưa xử lý"],
      ]
    : [];

  const marketingCards = dashboard?.marketing
    ? [
        ["Chi tiêu tiếp thị 30 ngày", formatVND(dashboard.marketing.spendVnd30d), "30 ngày gần nhất"],
        ["Giá trị quy về 30 ngày", formatVND(dashboard.marketing.attributedValueVnd30d), "30 ngày gần nhất"],
        [
          "Doanh thu trên chi phí quảng cáo 30 ngày",
          dashboard.marketing.roas30d == null
            ? "—"
            : `${num(dashboard.marketing.roas30d).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}x`,
          "Giá trị quy về / chi tiêu · 30 ngày",
        ],
        ["Lượt dùng mã giảm giá 30 ngày", num(dashboard.marketing.couponRedemptions30d).toLocaleString("vi-VN"), "30 ngày gần nhất"],
        ["Giảm giá mã ưu đãi 30 ngày", formatVND(dashboard.marketing.couponDiscountVnd30d), "30 ngày gần nhất"],
        ["Người đăng ký bản tin", num(dashboard.marketing.newsletterSubscribers).toLocaleString("vi-VN"), "Đang hoạt động"],
      ]
    : [];

  const vehicleColumns: TableProps<VehicleRow>["columns"] = [
    { title: "Xe", dataIndex: "modelName", render: (value: string, row) => <span className="font-semibold">{value}</span> },
    { title: "Đường dẫn", dataIndex: "modelSlug", render: (value: string | null) => <span className="font-mono text-xs">{value ?? "—"}</span> },
    { title: "Đơn hàng", dataIndex: "orders", render: (value: number) => num(value).toLocaleString("vi-VN") },
    { title: "Doanh thu", dataIndex: "revenueVnd", render: (value: string | number) => formatVND(value) },
  ];

  const dealerColumns: TableProps<DealerRow>["columns"] = [
    { title: "Đại lý", dataIndex: "dealerId", render: (value: string) => <span className="font-mono text-xs">{value}</span> },
    { title: "Đơn hàng", dataIndex: "orders", render: (value: number) => num(value).toLocaleString("vi-VN") },
    { title: "Doanh thu", dataIndex: "revenueVnd", render: (value: string | number) => formatVND(value) },
  ];

  const aiContext = `Kỳ đang xem: ${days} ngày`;
  const aiContextNote =
    days === "30"
      ? "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất, khớp kỳ đang xem."
      : "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; kỳ đang xem chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    `Phễu lái thử ${days} ngày qua đang tắc ở giai đoạn nào?`,
    `Doanh thu và tiền cọc ${days} ngày qua biến động thế nào?`,
    "Chiến dịch marketing nào đang hiệu quả?",
    "Mẫu xe nào bán chạy và nên bổ sung tồn kho?",
    "Thí nghiệm nào nên mở rộng hoặc dừng lại?",
    "Nguồn truy cập nào chuyển đổi tốt nhất?",
  ];

  return (
    <div className="space-y-6">
      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" className={`min-h-11 ${FOCUS}`} onClick={() => void loadDashboard()}>
              Thử lại
            </Button>
          }
        />
      )}
      {seriesError && (
        <Alert
          type="error"
          showIcon
          title={seriesError}
          action={
            <Button size="small" className={`min-h-11 ${FOCUS}`} onClick={() => void loadSeries(days)}>
              Thử lại
            </Button>
          }
        />
      )}
      {seriesLoaded && series?.truncated && (
        <Alert
          type="warning"
          showIcon
          title="Số liệu sự kiện tiếp thị trong khoảng này chỉ hiển thị một phần"
          description="Khoảng thời gian có hơn 100.000 sự kiện tiếp thị; các số liệu đơn hàng, thanh toán và lái thử vẫn đầy đủ."
        />
      )}
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Thống kê dữ liệu
      </Typography.Title>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Thống kê dữ liệu"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về phễu lái thử, doanh thu, chiến dịch, mẫu xe hoặc thí nghiệm…"
      />

      <JourneyDashboard/>
      <ExperimentPanel/>

      <section aria-label="Chỉ số toàn sàn (mọi thời điểm)" className="space-y-3">
        <Typography.Title level={3} style={{ margin: 0 }}>
          Toàn sàn
        </Typography.Title>
        {!loaded ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <KpiCard key={i} title="" value="" loading />
            ))}
          </div>
        ) : dashboard ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {allTimeCards.map(([label, value, hint]) => (
              <KpiCard key={label} title={label} value={value} deltaHint={hint} />
            ))}
          </div>
        ) : !error ? (
          <TableEmpty title="Chưa có chỉ số toàn sàn" />
        ) : null}
      </section>

      <section aria-label="Tiếp thị 30 ngày gần nhất" className="space-y-3">
        <Typography.Title level={3} style={{ margin: 0 }}>
          Tiếp thị · 30 ngày gần nhất
        </Typography.Title>
        {!loaded ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <KpiCard key={i} title="" value="" loading />
            ))}
          </div>
        ) : marketingCards.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {marketingCards.map(([label, value, hint]) => (
              <KpiCard key={label} title={label} value={value} deltaHint={hint} />
            ))}
          </div>
        ) : !error ? (
          <TableEmpty title="Chưa có dữ liệu tiếp thị" hint="Dữ liệu 30 ngày sẽ hiển thị khi API trả về chỉ số tiếp thị." />
        ) : null}
        {campaignRows.length > 0 && (
          <Card size="small" title="Chiến dịch theo trạng thái">
            <RankingBar
              title="Chiến dịch theo trạng thái"
              ariaLabel="Số chiến dịch theo trạng thái"
              items={campaignRows.map((row, index) => ({
                label: row.status,
                value: row.count,
                formatted: `${row.count.toLocaleString("vi-VN")} chiến dịch`,
                color: CHART_PALETTE[index % CHART_PALETTE.length] ?? CHART_COLORS.blue,
              }))}
              formatValue={(value) => `${value.toLocaleString("vi-VN")} chiến dịch`}
              emptyTitle="Chưa có chiến dịch"
            />
          </Card>
        )}
      </section>

      <section aria-label={`Chỉ số trong ${days} ngày`} className="space-y-3">
        <Typography.Title level={3} style={{ margin: 0 }}>
          Trong kỳ · {days} ngày
        </Typography.Title>
        {!seriesLoaded ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 8 }, (_, i) => (
              <KpiCard key={i} title="" value="" loading />
            ))}
          </div>
        ) : seriesError ? (
          <ChartError title="Không tải được chỉ số trong kỳ" message={seriesError} onRetry={() => void loadSeries(days)} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              title="Đơn hàng trong kỳ"
              value={periodOrders.toLocaleString("vi-VN")}
              deltaPct={series?.deltaPct?.orderCount}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesOrders}
              sparkColor={CHART_COLORS.blue}
            />
            <KpiCard
              title="Doanh thu đơn (không hủy)"
              value={formatVND(periodRevenueVnd)}
              deltaPct={series?.deltaPct?.revenueVnd}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesRevenue}
              sparkColor={CHART_COLORS.green}
            />
            <KpiCard
              title="Tiền cọc đã thu trong kỳ"
              value={formatVND(periodDepositsVnd)}
              deltaPct={series?.deltaPct?.depositsVnd}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesDeposits}
              sparkColor={CHART_COLORS.cyan}
            />
            <KpiCard
              title="Khách hàng mới trong kỳ"
              value={periodNewCustomers.toLocaleString("vi-VN")}
              deltaPct={series?.deltaPct?.newCustomers}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesNewCustomers}
              sparkColor={CHART_COLORS.amber}
            />
            <KpiCard
              title="Giảm giá đơn trong kỳ"
              value={formatVND(periodDiscountsVnd)}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesDiscounts}
              sparkColor={CHART_COLORS.rose}
            />
            <KpiCard
              title="Hoàn tiền trong kỳ"
              value={formatVND(periodRefundsVnd)}
              deltaHint={`${periodRefundCount.toLocaleString("vi-VN")} yêu cầu hoàn tiền`}
              sparklineValues={seriesRefunds}
              sparkColor={CHART_COLORS.rose}
            />
            <KpiCard
              title="Lái thử đã đặt trong kỳ"
              value={periodTestDrives.toLocaleString("vi-VN")}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesTestDrives}
              sparkColor={CHART_COLORS.green}
            />
            <KpiCard
              title="Đăng ký bản tin trong kỳ"
              value={periodNewsletter.toLocaleString("vi-VN")}
              deltaHint={`${days} ngày gần nhất`}
              sparklineValues={seriesNewsletter}
              sparkColor={CHART_COLORS.purple}
            />
          </div>
        )}
      </section>

      <Card
        title="Chuỗi thời gian"
        extra={
          <Segmented
            aria-label="Khoảng thời gian thống kê"
            value={days}
            onChange={(value) => setDays(String(value))}
            options={[
              { label: "7 ngày", value: "7" },
              { label: "30 ngày", value: "30" },
              { label: "90 ngày", value: "90" },
            ]}
          />
        }
      >
        {!seriesLoaded ? (
          <Skeleton active title={false} paragraph={{ rows: 6 }} />
        ) : seriesError ? (
          <ChartError title="Không tải được chuỗi thời gian" message={seriesError} onRetry={() => void loadSeries(days)} />
        ) : seriesDays.length === 0 ? (
          <TableEmpty title="Chưa có dữ liệu trong kỳ" hint="Chọn khoảng thời gian khác hoặc đợi dữ liệu phát sinh." />
        ) : (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Biểu đồ đơn hàng theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Đơn hàng theo ngày
                </Typography.Title>
                <TrendLineChart
                  title="Đơn hàng theo ngày"
                  buckets={seriesDates}
                  series={[{ label: "Đơn hàng", color: CHART_COLORS.blue, values: seriesOrders }]}
                  formatValue={(value) => `${value.toLocaleString("vi-VN")} đơn`}
                  formatAxis={(value) => value.toLocaleString("vi-VN", { maximumFractionDigits: 0 })}
                  area
                  emptyTitle="Chưa có đơn hàng trong kỳ"
                  emptyHint="Đơn hàng phát sinh sẽ hiển thị theo từng ngày."
                />
              </div>
              <div role="group" aria-label="Biểu đồ tiền cọc đã thu theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Tiền cọc đã thu theo ngày
                </Typography.Title>
                <AreaChart
                  title="Tiền cọc đã thu theo ngày"
                  seriesLabel="Tiền cọc"
                  data={seriesDays.map((day) => ({ label: day.date, value: toChartNumber(day.depositsVnd) }))}
                  color={CHART_COLORS.cyan}
                  formatValue={compactVnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có tiền cọc phát sinh trong kỳ"
                  emptyHint="Thanh toán cọc thành công sẽ hiển thị theo từng ngày."
                />
              </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Biểu đồ doanh thu và hoàn tiền theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Doanh thu và hoàn tiền theo ngày
                </Typography.Title>
                <TrendLineChart
                  title="Doanh thu và hoàn tiền theo ngày"
                  buckets={seriesDates}
                  series={[
                    { label: "Doanh thu đơn", color: CHART_COLORS.green, values: seriesRevenue },
                    { label: "Hoàn tiền", color: CHART_COLORS.rose, values: seriesRefunds },
                  ]}
                  formatValue={compactVnd}
                  formatAxis={compactVnd}
                  emptyTitle="Chưa có doanh thu hoặc hoàn tiền trong kỳ"
                  emptyHint="Doanh thu tính đơn không hủy theo ngày tạo đơn; hoàn tiền theo ngày tạo yêu cầu."
                />
              </div>
              <div role="group" aria-label="Biểu đồ khách hàng mới và giảm giá theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Khách hàng mới theo ngày
                </Typography.Title>
                <TrendLineChart
                  title="Khách hàng mới theo ngày"
                  buckets={seriesDates}
                  series={[{ label: "Khách hàng mới", color: CHART_COLORS.amber, values: seriesNewCustomers }]}
                  formatValue={(value) => `${value.toLocaleString("vi-VN")} khách`}
                  formatAxis={(value) => value.toLocaleString("vi-VN", { maximumFractionDigits: 0 })}
                  area
                  emptyTitle="Chưa có khách hàng mới trong kỳ"
                  emptyHint="Tài khoản CUSTOMER được tạo mới sẽ hiển thị theo ngày."
                />
              </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Biểu đồ lái thử và đăng ký bản tin theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Lái thử và đăng ký bản tin theo ngày
                </Typography.Title>
                <GroupedBarChart
                  title="Lái thử và đăng ký bản tin theo ngày"
                  buckets={seriesDates}
                  series={[
                    { label: "Lái thử đã đặt", color: CHART_COLORS.green, values: seriesTestDrives },
                    { label: "Đăng ký bản tin", color: CHART_COLORS.purple, values: seriesNewsletter },
                  ]}
                  formatValue={(value) => `${value.toLocaleString("vi-VN")} lượt`}
                  formatAxis={(value) => value.toLocaleString("vi-VN", { maximumFractionDigits: 0 })}
                  emptyTitle="Chưa có lượt lái thử hoặc đăng ký trong kỳ"
                  emptyHint="Cả hai chỉ số đang bằng 0 trong khoảng thời gian đã chọn."
                />
              </div>
              <div role="group" aria-label="Biểu đồ sự kiện tiếp thị theo ngày">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Sự kiện tiếp thị theo ngày
                </Typography.Title>
                <StackedBarChart
                  title="Sự kiện tiếp thị theo ngày"
                  buckets={seriesDates}
                  series={marketingSeries}
                  formatValue={(value) => `${value.toLocaleString("vi-VN")} sự kiện`}
                  formatAxis={(value) => value.toLocaleString("vi-VN", { maximumFractionDigits: 0 })}
                  emptyTitle="Chưa có sự kiện tiếp thị trong kỳ"
                  emptyHint="Sự kiện gửi/mở/bấm/quy đổi sẽ hiển thị khi phát sinh."
                />
              </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Cơ cấu sự kiện tiếp thị trong kỳ">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Cơ cấu sự kiện tiếp thị trong kỳ
                </Typography.Title>
                <DonutChart
                  title="Cơ cấu sự kiện tiếp thị trong kỳ"
                  ariaLabel="Tỷ trọng sự kiện tiếp thị theo loại"
                  data={marketingDonut}
                  centerLabel="Sự kiện"
                  formatValue={(value) => value.toLocaleString("vi-VN")}
                  emptyTitle="Chưa có sự kiện tiếp thị trong kỳ"
                  emptyHint="Tổng hợp theo loại sự kiện trong khoảng thời gian đã chọn."
                />
              </div>
              <div role="group" aria-label="Mật độ đơn hàng theo thứ và tuần">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Mật độ đơn hàng theo thứ và tuần
                </Typography.Title>
                <Heatmap
                  title="Mật độ đơn hàng theo thứ và tuần"
                  ariaLabel="Bảng nhiệt số đơn hàng theo thứ trong tuần và tuần"
                  rows={orderHeatmap.rows}
                  columns={orderHeatmap.columns}
                  values={orderHeatmap.values}
                  formatValue={(value) => value.toLocaleString("vi-VN")}
                  color={CHART_COLORS.blue}
                  emptyTitle="Chưa có đơn hàng để hiển thị bản đồ nhiệt"
                  emptyHint="Bản đồ nhiệt tính từ chuỗi đơn hàng thực tế trong kỳ."
                />
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card title="Phễu lái thử">
        {!seriesLoaded ? (
          <Skeleton active title={false} paragraph={{ rows: 4 }} />
        ) : seriesError ? (
          <ChartError title="Không tải được phễu lái thử" message={seriesError} onRetry={() => void loadSeries(days)} />
        ) : (
          <div className="space-y-5">
            <div className="grid gap-6 lg:grid-cols-2">
              <div role="group" aria-label="Số lượng theo giai đoạn lái thử">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Số lượng theo giai đoạn
                </Typography.Title>
                <RankingBar
                  title="Phễu lái thử theo giai đoạn"
                  ariaLabel="Số lượng lịch lái thử theo từng trạng thái"
                  items={funnelRows.map((row) => ({
                    label: row.label,
                    value: row.value,
                    formatted: row.value.toLocaleString("vi-VN"),
                    color: row.color,
                  }))}
                  formatValue={(value) => value.toLocaleString("vi-VN")}
                  emptyTitle="Chưa có lịch lái thử trong kỳ"
                  emptyHint="Các trạng thái yêu cầu/đặt lịch/hoàn thành/huỷ đang bằng 0."
                />
              </div>
              <div role="group" aria-label="Cơ cấu trạng thái lịch lái thử">
                <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 10 }}>
                  Cơ cấu trạng thái lịch lái thử
                </Typography.Title>
                <DonutChart
                  title="Cơ cấu trạng thái lịch lái thử"
                  data={funnelRows.map((row) => ({ label: row.label, value: row.value, color: row.color }))}
                  centerLabel="Lịch"
                  formatValue={(value) => value.toLocaleString("vi-VN")}
                  emptyTitle="Chưa có lịch lái thử trong kỳ"
                  emptyHint="Tỷ trọng trạng thái chỉ hiển thị khi có lịch phát sinh."
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                title="Tỉ lệ xác nhận lịch"
                value={formatPercentVi(requestedToBooked)}
                deltaHint="Đã đặt lịch / yêu cầu trong kỳ"
              />
              <KpiCard
                title="Tỉ lệ hoàn thành lái thử"
                value={formatPercentVi(bookedToCompleted)}
                deltaHint="Đã hoàn thành / đã đặt lịch"
              />
              <KpiCard
                title="Tỉ lệ huỷ / bỏ ngang"
                value={formatPercentVi(cancellationRate)}
                deltaHint="Lịch huỷ / tổng lịch lái thử trong kỳ"
              />
              <KpiCard
                title="Tỉ lệ đặt lịch → đơn hàng"
                value={formatPercentVi(conversionRate)}
                deltaHint={`${num(funnel?.bookedToOrder).toLocaleString("vi-VN")} đơn / ${num(funnel?.booked).toLocaleString("vi-VN")} lượt đặt`}
              />
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Tỉ lệ đặt lịch → đơn hàng trong kỳ:{" "}
              <strong>
                {num(series?.testDriveFunnel?.bookedToOrder).toLocaleString("vi-VN")} đơn /{" "}
                {num(series?.testDriveFunnel?.booked).toLocaleString("vi-VN")} lượt đặt ={" "}
                {pct(series?.testDriveFunnel?.conversionRate)}
              </strong>
            </Typography.Text>
          </div>
        )}
      </Card>

      {journeyEnabled && (
        <Card
          title="Phân tích nguồn truy cập · Hành trình"
          extra={
            <Button
              type={journeyLoaded ? "default" : "primary"}
              loading={journeyLoading}
              className={`min-h-11 ${FOCUS}`}
              onClick={() => void loadJourneySources(days)}
            >
              {journeyLoaded ? "Tải lại phân tích nguồn" : "Tải phân tích nguồn"}
            </Button>
          }
        >
          <Typography.Paragraph type="secondary" style={{ marginTop: 0, fontSize: 12 }}>
            Nguồn truy cập từ phiên đồng ý đo trong {days} ngày. Bộ lọc chiến dịch, thiết bị và mẫu xe nằm trong khối
            “Hành trình mua xe”; API hiện chưa trả về phân rã tổng hợp riêng cho các chiều này.
          </Typography.Paragraph>
          {journeyLoading ? (
            <Skeleton active title={false} paragraph={{ rows: 4 }} />
          ) : journeyError ? (
            <ChartError title="Không tải được phân tích nguồn" message={journeyError} onRetry={() => void loadJourneySources(days)} />
          ) : journeyLoaded && journeySources ? (
            <div role="group" aria-label="Xếp hạng nguồn truy cập theo số phiên">
              <RankingBar
                title="Nguồn truy cập có nhiều phiên nhất"
                ariaLabel="Nguồn truy cập xếp theo số phiên"
                items={journeySources
                  .filter((row) => num(row.sessions) > 0)
                  .map((row) => ({
                    label: row.name || "Không xác định",
                    value: num(row.sessions),
                    formatted: `${num(row.sessions).toLocaleString("vi-VN")} phiên`,
                    secondary: `${num(row.bookings).toLocaleString("vi-VN")} lịch · ${num(row.orders).toLocaleString("vi-VN")} đơn · tỉ lệ đặt lịch ${formatPercentVi(safePercent(num(row.bookings), num(row.sessions)))}`,
                  }))}
                formatValue={(value) => `${value.toLocaleString("vi-VN")} phiên`}
                maxItems={8}
                showShare
                shareTotal={journeyTotalSessions}
                emptyTitle="Chưa có nguồn truy cập nào trong kỳ"
                emptyHint="Dữ liệu xuất hiện khi khách đồng ý đo và phát sinh phiên."
              />
            </div>
          ) : (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Nhấn “Tải phân tích nguồn” để truy vấn dữ liệu hành trình cho kỳ đã chọn.
            </Typography.Text>
          )}
        </Card>
      )}

      <Card
        title="Xe bán chạy trong kỳ"
        extra={
          <Segmented
            aria-label="Cách xếp hạng xe bán chạy"
            value={vehicleTab}
            onChange={(value) => setVehicleTab(value as "byOrders" | "byRevenue")}
            options={[
              { label: "Theo đơn hàng", value: "byOrders" },
              { label: "Theo doanh thu", value: "byRevenue" },
            ]}
          />
        }
      >
        <div role="group" aria-label="Biểu đồ xếp hạng xe bán chạy" className="mb-5">
          <RankingBar
            title="Xe bán chạy trong kỳ"
            ariaLabel="Xếp hạng xe bán chạy trong kỳ"
            loading={!seriesLoaded}
            items={vehicles.map((row) => ({
              label: row.modelName,
              value: vehicleTab === "byOrders" ? num(row.orders) : num(row.revenueVnd),
              formatted:
                vehicleTab === "byOrders"
                  ? `${num(row.orders).toLocaleString("vi-VN")} đơn`
                  : formatVND(row.revenueVnd),
              secondary: `${num(row.orders).toLocaleString("vi-VN")} đơn · ${formatVND(row.revenueVnd)}`,
            }))}
            formatValue={(value) => value.toLocaleString("vi-VN")}
            maxItems={5}
            error={seriesError || undefined}
            onRetry={() => void loadSeries(days)}
            emptyTitle="Chưa có đơn hàng trong kỳ"
            emptyHint="Top xe được tổng hợp từ đơn hàng và snapshot báo giá."
          />
        </div>
        <Table<VehicleRow>
          size="middle"
          rowKey={(row) => `${row.modelSlug ?? row.modelName}`}
          loading={!seriesLoaded}
          pagination={{ pageSize: 5, hideOnSinglePage: true }}
          locale={{
            emptyText: <TableEmpty title="Chưa có đơn hàng trong kỳ" hint="Top xe được tổng hợp từ đơn hàng và snapshot báo giá." />,
          }}
          columns={vehicleColumns}
          dataSource={vehicles}
        />
      </Card>

      <Card title="Bảng xếp hạng đại lý trong kỳ">
        <div role="group" aria-label="Biểu đồ xếp hạng đại lý" className="mb-5">
          <RankingBar
            title="Đại lý theo doanh thu trong kỳ"
            ariaLabel="Xếp hạng đại lý theo doanh thu"
            loading={!seriesLoaded}
            items={dealers.map((row) => ({
              label: row.dealerId,
              value: num(row.revenueVnd),
              formatted: formatVND(row.revenueVnd),
              secondary: `${num(row.orders).toLocaleString("vi-VN")} đơn hàng`,
            }))}
            formatValue={(value) => formatVND(value)}
            maxItems={8}
            error={seriesError || undefined}
            onRetry={() => void loadSeries(days)}
            emptyTitle="Chưa có dữ liệu đại lý trong kỳ"
            emptyHint="Đơn hàng phát sinh trong kỳ sẽ được tổng hợp theo đại lý tại đây."
          />
        </div>
        <Table<DealerRow>
          size="middle"
          rowKey="dealerId"
          loading={!seriesLoaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 560 }}
          locale={{
            emptyText: <TableEmpty title="Chưa có dữ liệu đại lý trong kỳ" hint="Đơn hàng phát sinh trong kỳ sẽ được tổng hợp theo đại lý tại đây." />,
          }}
          columns={dealerColumns}
          dataSource={dealers}
        />
      </Card>
    </div>
  );
}
