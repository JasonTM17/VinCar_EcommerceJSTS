"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {JourneyDashboard} from "@/components/admin/JourneyDashboard";
import {ExperimentPanel} from "@/components/admin/ExperimentPanel";
import { Alert, App, Card, Segmented, Skeleton, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatVND } from "@/lib/formatters";
import { compactVnd } from "@/components/admin/cockpit/DarkTrendChart";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type Dashboard = {
  orders?: { total?: number; conversionRate?: number; completionRate?: number; cancelled?: number };
  money?: { depositsCollectedVnd?: string | number; refundsPendingVnd?: string | number };
  marketing?: {
    couponRedemptions30d?: number;
    couponDiscountVnd30d?: string | number;
    newsletterSubscribers?: number;
    spendVnd30d?: string | number;
    attributedValueVnd30d?: string | number;
    roas30d?: number | null;
  };
  testDrives?: { total?: number; byStatus?: Record<string, number> };
};

type SeriesDay = {
  date: string;
  orders: number;
  depositsVnd: string | number;
  testDrives: number;
  newsletterSubscribes: number;
  marketingEvents: Record<string, number>;
};

type VehicleRow = { modelName: string; modelSlug: string | null; orders: number; revenueVnd: string | number };
type DealerRow = { dealerId: string; orders: number; revenueVnd: string | number };

type SeriesResponse = {
  days?: number;
  from?: string;
  to?: string;
  series?: SeriesDay[];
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

type FunnelRow = { key: string; label: string; value: number; color: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const num = (value: number | string | null | undefined) => Number(value ?? 0);
const pct = (value: number | null | undefined) => `${num(value).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
const dayLabel = (iso: string) => {
  const [, month = "", day = ""] = iso.split("-");
  return `${day}/${month}`;
};

/** Hand-rolled CSS bar chart (no chart dependency): one flex column per day with a native tooltip. */
function BarChart({
  data,
  color,
  format,
  height = 176,
}: {
  data: Array<{ label: string; value: number }>;
  color: string;
  format: (value: number) => string;
  height?: number;
}) {
  const max = Math.max(1, ...data.map((point) => point.value));
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }}>
        {data.map((point) => (
          <div
            key={point.label}
            className="min-w-[6px] flex-1 rounded-t-[3px] transition-all hover:opacity-80"
            style={{ height: `${Math.max(point.value > 0 ? 2 : 0, (point.value / max) * 100)}%`, backgroundColor: color }}
            title={`${point.label}: ${format(point.value)}`}
          />
        ))}
      </div>
      <div className="mt-1 flex gap-[3px] text-[10px] text-[#8a919e]">
        {data.map((point, index) => (
          <span key={point.label} className="min-w-[6px] flex-1 truncate text-center">
            {data.length > 14 && index % Math.ceil(data.length / 10) !== 0 ? "" : dayLabel(point.label)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Horizontal funnel bar: width is relative to the largest stage. */
function FunnelBar({ row, max }: { row: FunnelRow; max: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-28 shrink-0 text-xs font-semibold text-[#c0c7d4]">{row.label}</span>
      <div className="h-6 flex-1 rounded-full bg-white/[0.06]">
        <div
          className="flex h-6 items-center justify-end rounded-full px-2"
          style={{ width: `${max === 0 ? 0 : Math.max(row.value > 0 ? 4 : 0, (row.value / max) * 100)}%`, backgroundColor: row.color }}
        >
          <span className="text-[11px] font-bold text-[#051424]">{row.value.toLocaleString("vi-VN")}</span>
        </div>
      </div>
    </div>
  );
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

  const loadDashboard = useCallback(async () => {
    setError("");
    try {
      setDashboard(await apiFetch<Dashboard>("/admin/analytics", { token: token() }));
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  const loadSeries = useCallback(async (windowDays: string) => {
    setSeriesError("");
    setSeriesLoaded(false);
    try {
      setSeries(await apiFetch<SeriesResponse>(`/admin/analytics/series?days=${windowDays}`, { token: token() }));
    } catch (e) {
      setSeriesError(apiErrorMessageVi(e));
    } finally {
      setSeriesLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    void loadSeries(days);
  }, [days, loadSeries]);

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
  const funnelMax = Math.max(1, ...funnelRows.map((row) => row.value));

  const vehicles = series?.topVehicles?.[vehicleTab] ?? [];
  const dealers = Array.isArray(series?.dealerLeaderboard) ? series!.dealerLeaderboard! : [];

  const cards = dashboard
    ? [
        ["Tổng đơn hàng", num(dashboard.orders?.total).toLocaleString("vi-VN")],
        ["Tỉ lệ đặt cọc", pct(dashboard.orders?.conversionRate)],
        ["Tiền cọc đã thu", formatVND(dashboard.money?.depositsCollectedVnd)],
        ["Hoàn tiền đang chờ", formatVND(dashboard.money?.refundsPendingVnd)],
        ["Chi tiêu tiếp thị 30 ngày", formatVND(dashboard.marketing?.spendVnd30d)],
        ["Giá trị quy về 30 ngày", formatVND(dashboard.marketing?.attributedValueVnd30d)],
        ["Doanh thu trên chi phí quảng cáo 30 ngày", dashboard.marketing?.roas30d == null ? "—" : `${num(dashboard.marketing.roas30d).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}x`],
        ["Người đăng ký bản tin", num(dashboard.marketing?.newsletterSubscribers).toLocaleString("vi-VN")],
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

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon title={error} />}
      {seriesError && <Alert type="error" showIcon title={seriesError} />}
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

      <JourneyDashboard/>
      <ExperimentPanel/>
      {!loaded ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <KpiCard key={i} title="" value="" loading />
          ))}
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(([label, value]) => (
            <KpiCard key={label} title={label} value={value} />
          ))}
        </section>
      )}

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
        ) : seriesDays.length === 0 ? (
          <TableEmpty title="Chưa có dữ liệu trong kỳ" hint="Chọn khoảng thời gian khác hoặc đợi dữ liệu phát sinh." />
        ) : (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <Typography.Title level={2} style={{ marginBottom: 8 }}>
                  Đơn hàng theo ngày
                </Typography.Title>
                <BarChart
                  data={seriesDays.map((day) => ({ label: day.date, value: num(day.orders) }))}
                  color="#3b9dff"
                  format={(value) => `${value.toLocaleString("vi-VN")} đơn`}
                />
              </div>
              <div>
                <Typography.Title level={2} style={{ marginBottom: 8 }}>
                  Tiền cọc đã thu theo ngày
                </Typography.Title>
                <BarChart
                  data={seriesDays.map((day) => ({ label: day.date, value: num(day.depositsVnd) }))}
                  color="#22d3ee"
                  format={(value) => compactVnd(value)}
                />
              </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div>
                <Typography.Title level={2} style={{ marginBottom: 8 }}>
                  Lái thử đã đặt theo ngày
                </Typography.Title>
                <BarChart
                  data={seriesDays.map((day) => ({ label: day.date, value: num(day.testDrives) }))}
                  color="#34d399"
                  format={(value) => `${value.toLocaleString("vi-VN")} lượt`}
                />
              </div>
              <div>
                <Typography.Title level={2} style={{ marginBottom: 8 }}>
                  Đăng ký bản tin theo ngày
                </Typography.Title>
                <BarChart
                  data={seriesDays.map((day) => ({ label: day.date, value: num(day.newsletterSubscribes) }))}
                  color="#8c8fff"
                  format={(value) => `${value.toLocaleString("vi-VN")} người`}
                />
              </div>
            </div>
            <div>
              <Typography.Title level={2} style={{ marginBottom: 8 }}>
                Sự kiện tiếp thị trong kỳ (theo loại)
              </Typography.Title>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                {[
                  ["SENT", "Đã gửi"],
                  ["OPENED", "Đã mở"],
                  ["CLICKED", "Đã bấm"],
                  ["SUBSCRIBED", "Đăng ký"],
                  ["CONVERTED", "Quy đổi"],
                  ["SPEND", "Chi tiêu"],
                ].map(([type, label]) => (
                  <div key={type} className="rounded-xl border border-white/5 bg-[#010f1f]/50 px-3 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8a919e]">{label}</div>
                    <div className="text-lg font-extrabold tabular-nums text-[#d4e4fa]">
                      {num(marketingTotals[type]).toLocaleString("vi-VN")}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card title="Phễu lái thử">
        {!seriesLoaded ? (
          <Skeleton active title={false} paragraph={{ rows: 4 }} />
        ) : (
          <div className="space-y-3">
            {funnelRows.map((row) => (
              <FunnelBar key={row.key} row={row} max={funnelMax} />
            ))}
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
