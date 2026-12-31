"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Popconfirm, Select, Space, Table, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { DonutChart, GroupedBarChart, KpiCard, RankingBar } from "@/components/admin/AdminStatCharts";
import { CHART_COLORS, formatPercentVi, safePercent, toChartNumber } from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";

type AgingBucket = {
  key: string;
  label: string;
  minDays: number;
  maxDays: number | null;
  count: number;
  valueVnd: string;
};

type DealerHealth = {
  dealerId: string;
  dealerName: string;
  province: string;
  inStock: number;
  inTransit: number;
  preorder: number;
  reserved: number;
  allocated: number;
  staleCount: number;
  inStockValueVnd: string;
  oldestInStockAgeDays: number;
  avgInStockAgeDays: number;
};

type ModelHealth = {
  modelId: string;
  modelName: string;
  slug: string;
  inStock: number;
  inTransit: number;
  preorder: number;
  reserved: number;
  allocated: number;
  staleCount: number;
  inStockValueVnd: string;
  oldestInStockAgeDays: number;
};

type AgingUnit = {
  id: string;
  vin: string | null;
  dealerId: string;
  dealerName: string;
  modelId: string;
  modelName: string;
  trimName: string | null;
  status: string;
  createdAt: string;
  ageDays: number;
  valueVnd: string;
};

type HeldReservation = {
  id: string;
  orderId: string;
  orderStatus: string;
  dealerId: string;
  expiresAt: string;
  createdAt: string;
  state: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED";
  minutesUntilExpiry: number;
  unitVin: string | null;
  unitModelName: string | null;
};

type InventoryAlert = {
  code: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  count: number;
  valueVnd?: string;
  message: string;
};

type InventoryHealth = {
  generatedAt: string;
  staleDays: number;
  truncated: boolean;
  summary: {
    totalUnits: number;
    activeUnits: number;
    byStatus: Record<string, number>;
    inStock: number;
    inTransit: number;
    preorder: number;
    reserved: number;
    allocated: number;
    inStockValueVnd: string;
    aging: {
      avgInStockAgeDays: number;
      oldestAgeDays: number;
      staleCount: number;
      staleValueVnd: string;
      buckets: AgingBucket[];
    };
    reservations: {
      held: number;
      expired: number;
      expiringSoon: number;
      earliestExpiryAt: string | null;
    };
  };
  byDealer: DealerHealth[];
  byModel: ModelHealth[];
  agingUnits: AgingUnit[];
  heldReservations: HeldReservation[];
  alerts: InventoryAlert[];
  thresholds: { staleDays: number; expiringSoonMinutes: number; maxUnitsAnalyzed: number };
};

type Dealer = { id: string; name: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const RESERVATION_STATE: Record<HeldReservation["state"], { label: string; tone: string }> = {
  ACTIVE: { label: "Đang giữ", tone: "ACTIVE" },
  EXPIRING_SOON: { label: "Sắp hết hạn", tone: "PENDING" },
  EXPIRED: { label: "Đã hết hạn", tone: "EXPIRED" },
};

const STATUS_LABELS: Record<string, string> = {
  IN_STOCK: "Trong kho",
  IN_TRANSIT: "Đang vận chuyển",
  PREORDER: "Đặt trước",
  RESERVED: "Đang giữ",
  ALLOCATED: "Đã phân bổ",
  SOLD: "Đã bán",
};

const STATUS_COLORS: Record<string, string> = {
  IN_STOCK: CHART_COLORS.green,
  IN_TRANSIT: CHART_COLORS.blue,
  PREORDER: CHART_COLORS.purple,
  RESERVED: CHART_COLORS.amber,
  ALLOCATED: CHART_COLORS.cyan,
  SOLD: CHART_COLORS.slate,
};

const AGING_COLORS: Record<string, string> = {
  "0_30": CHART_COLORS.green,
  "31_60": CHART_COLORS.blue,
  "61_90": CHART_COLORS.amber,
  over_90: CHART_COLORS.rose,
};

const ALERT_SEVERITY_META: Record<InventoryAlert["severity"], { label: string; color: string }> = {
  CRITICAL: { label: "Nghiêm trọng", color: CHART_COLORS.rose },
  WARNING: { label: "Cảnh báo", color: CHART_COLORS.amber },
  INFO: { label: "Thông tin", color: CHART_COLORS.blue },
};

function agingColor(key: string): string {
  return AGING_COLORS[key] ?? CHART_COLORS.blue;
}

function expiresInLabel(minutes: number): string {
  if (minutes <= 0) {
    const overdue = Math.abs(minutes);
    return overdue >= 60 ? `Quá ${Math.floor(overdue / 60)} giờ ${overdue % 60} phút` : `Quá ${overdue} phút`;
  }
  if (minutes >= 60) return `Còn ${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
  return `Còn ${minutes} phút`;
}

export default function AdminInventoryPage() {
  const { message } = App.useApp();
  const [health, setHealth] = useState<InventoryHealth | null>(null);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [dealerId, setDealerId] = useState("");
  const [staleDays, setStaleDays] = useState("90");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [releasing, setReleasing] = useState(false);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (dealerId) params.set("dealerId", dealerId);
      params.set("staleDays", staleDays);
      const data = await apiFetch<InventoryHealth>(`/admin/inventory/health?${params.toString()}`, { token: token() });
      setHealth(data);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [dealerId, staleDays]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiFetch<Dealer[]>("/dealers")
      .then((list) => setDealers(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  async function releaseExpired() {
    setReleasing(true);
    setError("");
    try {
      const result = await apiFetch<{ released: number; remaining?: number }>("/admin/inventory/release-expired", {
        method: "POST",
        token: token(),
      });
      const backlog = typeof result.remaining === "number" && result.remaining > 0 ? ` Còn ${result.remaining} lượt chờ xử lý.` : "";
      void message.success(`Đã giải phóng ${result.released} lượt giữ chỗ hết hạn.${backlog}`);
      await load();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setError(msg);
      void message.error(msg);
    } finally {
      setReleasing(false);
    }
  }

  const staleThreshold = health?.staleDays ?? Number(staleDays);
  const summary = health?.summary;
  const inStockCount = summary?.inStock ?? 0;
  const buckets = useMemo(() => summary?.aging.buckets ?? [], [summary]);

  const selectedDealerName = dealers.find((dealer) => dealer.id === dealerId)?.name;
  const aiContext = `Tồn lâu ≥ ${staleThreshold} ngày · ${selectedDealerName ?? "Tất cả đại lý"}`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc tồn kho hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    `Tồn kho tồn lâu ≥ ${staleThreshold} ngày nên xử lý thế nào?`,
    "Đại lý nào đang giữ giá trị tồn kho lớn nhất?",
    "Dòng xe nào tồn lâu và nên cân nhắc ngừng nhập thêm?",
    "Lượt giữ chỗ sắp hết hạn có rủi ro gì cần xử lý?",
    "Có nên giải phóng giữ chỗ hết hạn ngay không?",
    "Cơ cấu trạng thái xe đang bất thường ở đâu?",
  ];

  const agingDonut = buckets.map((bucket) => ({
    label: bucket.label,
    value: bucket.count,
    color: agingColor(bucket.key),
    formatted: `${formatCount(bucket.count)} xe`,
    secondary: `${formatVnd(bucket.valueVnd)} · ${formatPercentVi(safePercent(bucket.count, inStockCount))}`,
  }));
  const agingValueRanking = buckets
    .map((bucket) => ({
      label: bucket.label,
      value: Math.max(0, toChartNumber(bucket.valueVnd)),
      formatted: formatVnd(bucket.valueVnd),
      secondary: `${formatCount(bucket.count)} xe · ${formatPercentVi(safePercent(bucket.count, inStockCount))} tồn kho`,
      color: agingColor(bucket.key),
    }))
    .sort((a, b) => b.value - a.value);
  const agingCountChart = {
    buckets: buckets.map((bucket) => bucket.label),
    series: [
      {
        label: "Số xe trong kho",
        color: CHART_COLORS.blue,
        values: buckets.map((bucket) => bucket.count),
      },
    ],
  };
  const dealerValueRanking = [...(health?.byDealer ?? [])]
    .sort((a, b) => toChartNumber(b.inStockValueVnd) - toChartNumber(a.inStockValueVnd))
    .slice(0, 8)
    .map((dealer) => ({
      label: dealer.dealerName,
      value: Math.max(0, toChartNumber(dealer.inStockValueVnd)),
      formatted: formatVnd(dealer.inStockValueVnd),
      secondary: `${formatCount(dealer.inStock)} xe trong kho · ${formatCount(dealer.staleCount)} tồn lâu · ${dealer.province}`,
    }));
  const dealerValueTotal = (health?.byDealer ?? []).reduce(
    (sum, dealer) => sum + Math.max(0, toChartNumber(dealer.inStockValueVnd)),
    0,
  );
  const modelValueTotal = (health?.byModel ?? []).reduce(
    (sum, model) => sum + Math.max(0, toChartNumber(model.inStockValueVnd)),
    0,
  );
  const modelValueRanking = [...(health?.byModel ?? [])]
    .sort((a, b) => toChartNumber(b.inStockValueVnd) - toChartNumber(a.inStockValueVnd))
    .slice(0, 8)
    .map((model) => ({
      label: model.modelName,
      value: Math.max(0, toChartNumber(model.inStockValueVnd)),
      formatted: formatVnd(model.inStockValueVnd),
      secondary: `${formatCount(model.inStock)} xe trong kho · lâu nhất ${model.oldestInStockAgeDays} ngày`,
    }));
  const statusOrder = ["IN_STOCK", "IN_TRANSIT", "PREORDER", "RESERVED", "ALLOCATED", "SOLD"];
  const statusDonut = statusOrder
    .map((key) => ({
      label: STATUS_LABELS[key] ?? key,
      value: summary?.byStatus?.[key] ?? 0,
      color: STATUS_COLORS[key] ?? CHART_COLORS.slate,
      formatted: `${formatCount(summary?.byStatus?.[key] ?? 0)} xe`,
    }))
    .filter((item) => item.value > 0);
  const alertSeverityDonut = (Object.keys(ALERT_SEVERITY_META) as InventoryAlert["severity"][])
    .map((severity) => {
      const count = (health?.alerts ?? []).filter((alert) => alert.severity === severity).length;
      return {
        label: ALERT_SEVERITY_META[severity].label,
        value: count,
        color: ALERT_SEVERITY_META[severity].color,
        formatted: `${formatCount(count)} cảnh báo`,
      };
    })
    .filter((item) => item.value > 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Sức khỏe kho xe
          </Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Tuổi tồn kho tính từ ngày tạo bản ghi xe; giá trị theo giá niêm yết của phiên bản.
          </Typography.Text>
        </div>
        <Space wrap>
          <Select
            aria-label="Lọc theo đại lý"
            allowClear
            placeholder="Tất cả đại lý"
            value={dealerId || undefined}
            onChange={(value) => setDealerId(value ?? "")}
            options={dealers.map((dealer) => ({ value: dealer.id, label: dealer.name }))}
            style={{ width: 200 }}
          />
          <Select
            aria-label="Ngưỡng tồn lâu (ngày)"
            value={staleDays}
            onChange={setStaleDays}
            options={[
              { value: "60", label: "Tồn lâu ≥ 60 ngày" },
              { value: "90", label: "Tồn lâu ≥ 90 ngày" },
              { value: "120", label: "Tồn lâu ≥ 120 ngày" },
            ]}
            style={{ width: 180 }}
          />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
            Làm mới
          </Button>
          <Popconfirm
            title="Giải phóng toàn bộ lượt giữ chỗ đã hết hạn?"
            okText="Giải phóng"
            cancelText="Hủy"
            onConfirm={() => releaseExpired()}
          >
            <Button type="primary" loading={releasing}>
              Giải phóng hết hạn
            </Button>
          </Popconfirm>
        </Space>
      </div>

      {error ? <Alert type="error" showIcon title={error} closable onClose={() => setError("")} /> : null}

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Sức khỏe kho xe"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về tồn kho tồn lâu, giá trị theo đại lý, giữ chỗ hoặc trạng thái xe…"
      />

      {health && health.alerts.length > 0 ? (
        <section aria-label="Cảnh báo tồn kho" className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-2">
            {health.alerts.map((alert) => (
              <Alert
                key={alert.code}
                showIcon
                type={alert.severity === "CRITICAL" ? "error" : alert.severity === "WARNING" ? "warning" : "info"}
                title={alert.message}
                description={
                  alert.valueVnd !== undefined
                    ? `Giá trị tồn liên quan: ${formatVnd(alert.valueVnd)}`
                    : undefined
                }
              />
            ))}
          </div>
          <Card size="small" title="Mức độ cảnh báo">
            <DonutChart
              title="Phân bố cảnh báo tồn kho theo mức độ"
              ariaLabel="Phân bố cảnh báo tồn kho theo mức độ"
              data={alertSeverityDonut}
              centerLabel="Cảnh báo"
              formatValue={(value) => `${formatCount(value)} cảnh báo`}
              totalFormatted={formatCount(health.alerts.length)}
              emptyTitle="Không có cảnh báo"
            />
          </Card>
        </section>
      ) : null}

      {!health && loading ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <KpiCard key={index} title="" value="" loading />
          ))}
        </section>
      ) : summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-label="Chỉ số sức khỏe kho xe">
            <KpiCard
              title="Tồn kho khả dụng"
              value={formatCount(summary.inStock)}
              meta={formatVnd(summary.inStockValueVnd)}
              deltaHint={`${formatPercentVi(safePercent(summary.inStock, summary.totalUnits))} tổng xe`}
            />
            <KpiCard
              title="Vận chuyển / đặt trước"
              value={formatCount(summary.inTransit + summary.preorder)}
              meta={`${formatCount(summary.inTransit)} vận chuyển · ${formatCount(summary.preorder)} đặt trước`}
              deltaHint={`${formatPercentVi(safePercent(summary.inTransit + summary.preorder, summary.totalUnits))} tổng xe`}
            />
            <KpiCard
              title="Đang giữ / phân bổ"
              value={formatCount(summary.reserved + summary.allocated)}
              meta={`${formatCount(summary.reserved)} giữ · ${formatCount(summary.allocated)} phân bổ`}
              deltaHint={`${formatPercentVi(safePercent(summary.reserved + summary.allocated, summary.totalUnits))} tổng xe`}
            />
            <KpiCard
              title="Tổng xe hoạt động"
              value={formatCount(summary.activeUnits)}
              meta={`${formatCount(summary.byStatus.SOLD ?? 0)} xe đã bán`}
              deltaHint={`${formatCount(summary.totalUnits)} xe ghi nhận`}
            />
            <KpiCard
              title="Tuổi tồn trung bình"
              value={`${summary.aging.avgInStockAgeDays} ngày`}
              meta={`Lâu nhất ${summary.aging.oldestAgeDays} ngày`}
              deltaHint={`Ngưỡng tồn lâu ${staleThreshold} ngày`}
            />
            <KpiCard
              title={`Tồn lâu (≥ ${staleThreshold} ngày)`}
              value={formatCount(summary.aging.staleCount)}
              meta={formatVnd(summary.aging.staleValueVnd)}
              deltaHint={`${formatPercentVi(safePercent(summary.aging.staleCount, summary.inStock))} xe trong kho`}
            />
          </section>

          <Card title="Phân bố tuổi tồn kho (xe trong kho)" size="small">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {buckets.map((bucket) => {
                const share = safePercent(bucket.count, inStockCount) ?? 0;
                const tone = agingColor(bucket.key);
                return (
                  <div key={bucket.key} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#c0c7d4]">
                      <span>{bucket.label}</span>
                      <span>{formatPercentVi(share)}</span>
                    </div>
                    <div className="mt-2 text-2xl font-bold tabular-nums text-[#e2e6ee]">{formatCount(bucket.count)} xe</div>
                    <div className="mt-1 text-xs text-[#8a919e]">{formatVnd(bucket.valueVnd)}</div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, share))}%`, backgroundColor: tone }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 grid gap-5 border-t border-white/10 pt-5 xl:grid-cols-2">
              <div>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Cơ cấu số xe theo nhóm tuổi
                </Typography.Text>
                <div className="mt-3">
                  <DonutChart
                    title="Cơ cấu số xe theo nhóm tuổi tồn kho"
                    ariaLabel="Cơ cấu số xe theo nhóm tuổi tồn kho"
                    data={agingDonut}
                    centerLabel="Trong kho"
                    totalFormatted={`${formatCount(inStockCount)} xe`}
                    formatValue={(value) => `${formatCount(value)} xe`}
                    emptyTitle="Chưa có xe trong kho để phân bố tuổi tồn"
                  />
                </div>
              </div>
              <div className="space-y-4">
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Số xe theo nhóm tuổi
                  </Typography.Text>
                  <div className="mt-3">
                    <GroupedBarChart
                      title="Số xe trong kho theo nhóm tuổi"
                      ariaLabel="Số xe trong kho theo nhóm tuổi"
                      buckets={agingCountChart.buckets}
                      series={agingCountChart.series}
                      height={200}
                      formatValue={(value) => `${formatCount(value)} xe`}
                      emptyTitle="Chưa có xe trong kho để phân bố tuổi tồn"
                    />
                  </div>
                </div>
                <RankingBar
                  title="Giá trị tồn theo nhóm tuổi"
                  ariaLabel="Giá trị tồn kho theo nhóm tuổi"
                  items={agingValueRanking}
                  formatValue={(value) => formatVnd(value)}
                  emptyTitle="Chưa có giá trị tồn theo nhóm tuổi"
                />
              </div>
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card title="Giá trị tồn kho theo đại lý" size="small">
              <RankingBar
                title="Giá trị tồn kho theo đại lý"
                ariaLabel="Xếp hạng đại lý theo giá trị tồn kho"
                items={dealerValueRanking}
                formatValue={(value) => formatVnd(value)}
                showShare
                shareTotal={dealerValueTotal}
                emptyTitle="Chưa có giá trị tồn kho theo đại lý"
              />
            </Card>
            <Card title="Giá trị tồn kho theo dòng xe" size="small">
              <RankingBar
                title="Giá trị tồn kho theo dòng xe"
                ariaLabel="Xếp hạng dòng xe theo giá trị tồn kho"
                items={modelValueRanking}
                formatValue={(value) => formatVnd(value)}
                showShare
                shareTotal={modelValueTotal}
                emptyTitle="Chưa có giá trị tồn kho theo dòng xe"
              />
            </Card>
            <Card title="Cơ cấu trạng thái xe" size="small">
              <DonutChart
                title="Cơ cấu trạng thái xe"
                ariaLabel="Phân bố trạng thái xe trong hệ thống"
                data={statusDonut}
                centerLabel="Trạng thái"
                totalFormatted={`${formatCount(statusDonut.reduce((sum, item) => sum + item.value, 0))} xe`}
                formatValue={(value) => `${formatCount(value)} xe`}
                emptyTitle="Chưa có xe theo trạng thái"
              />
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card title="Theo đại lý" size="small" extra={<Typography.Text type="secondary">{formatCount(health.byDealer.length)} đại lý</Typography.Text>}>
              <Table<DealerHealth>
                size="small"
                rowKey="dealerId"
                loading={loading}
                dataSource={health.byDealer}
                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                scroll={{ x: 760 }}
                locale={{ emptyText: <TableEmpty title="Chưa có xe trong kho" hint="Thêm xe tại trang Vận hành để bắt đầu theo dõi." /> }}
                columns={[
                  {
                    title: "Đại lý",
                    dataIndex: "dealerName",
                    render: (value: string, row) => (
                      <div>
                        <div className="font-semibold">{value}</div>
                        <div className="text-[11px] text-slate-500">{row.province}</div>
                      </div>
                    ),
                  },
                  { title: "Trong kho", dataIndex: "inStock", align: "right", width: 80, render: (value: number) => formatCount(value) },
                  {
                    title: "Vận chuyển",
                    dataIndex: "inTransit",
                    align: "right",
                    width: 90,
                    render: (value: number, row) => formatCount(value + row.preorder),
                  },
                  { title: "Giữ", dataIndex: "reserved", align: "right", width: 60, render: (value: number) => formatCount(value) },
                  { title: "Phân bổ", dataIndex: "allocated", align: "right", width: 70, render: (value: number) => formatCount(value) },
                  {
                    title: "Tồn lâu",
                    dataIndex: "staleCount",
                    align: "right",
                    width: 80,
                    render: (value: number) => (
                      <span className={value > 0 ? "font-semibold text-red-600" : ""}>{formatCount(value)}</span>
                    ),
                  },
                  {
                    title: "Giá trị tồn",
                    dataIndex: "inStockValueVnd",
                    align: "right",
                    render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                  },
                  {
                    title: "Tuổi TB",
                    dataIndex: "avgInStockAgeDays",
                    align: "right",
                    width: 80,
                    render: (value: number, row) => `${value} / ${row.oldestInStockAgeDays} ngày`,
                  },
                ]}
              />
            </Card>

            <Card title="Theo dòng xe" size="small" extra={<Typography.Text type="secondary">{formatCount(health.byModel.length)} dòng xe</Typography.Text>}>
              <Table<ModelHealth>
                size="small"
                rowKey="modelId"
                loading={loading}
                dataSource={health.byModel}
                pagination={{ pageSize: 8, hideOnSinglePage: true }}
                scroll={{ x: 720 }}
                locale={{ emptyText: <TableEmpty title="Chưa có xe trong kho" hint="Thêm xe tại trang Vận hành để bắt đầu theo dõi." /> }}
                columns={[
                  { title: "Dòng xe", dataIndex: "modelName", render: (value: string) => <span className="font-semibold">{value}</span> },
                  { title: "Trong kho", dataIndex: "inStock", align: "right", width: 80, render: (value: number) => formatCount(value) },
                  {
                    title: "Vận chuyển",
                    dataIndex: "inTransit",
                    align: "right",
                    width: 90,
                    render: (value: number, row) => formatCount(value + row.preorder),
                  },
                  { title: "Giữ", dataIndex: "reserved", align: "right", width: 60, render: (value: number) => formatCount(value) },
                  { title: "Phân bổ", dataIndex: "allocated", align: "right", width: 70, render: (value: number) => formatCount(value) },
                  {
                    title: "Tồn lâu",
                    dataIndex: "staleCount",
                    align: "right",
                    width: 80,
                    render: (value: number) => (
                      <span className={value > 0 ? "font-semibold text-red-600" : ""}>{formatCount(value)}</span>
                    ),
                  },
                  {
                    title: "Giá trị tồn",
                    dataIndex: "inStockValueVnd",
                    align: "right",
                    render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                  },
                  {
                    title: "Lâu nhất",
                    dataIndex: "oldestInStockAgeDays",
                    align: "right",
                    width: 90,
                    render: (value: number) => `${value} ngày`,
                  },
                ]}
              />
            </Card>
          </div>

          <Card
            title="Xe tồn lâu nhất"
            size="small"
            extra={<Typography.Text type="secondary">Tối đa 20 xe cũ nhất còn trong kho</Typography.Text>}
          >
            <Table<AgingUnit>
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={health.agingUnits}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 860 }}
              locale={{ emptyText: <TableEmpty title="Không có xe tồn kho" hint="Kho hiện không có xe nào ở trạng thái IN_STOCK." /> }}
              columns={[
                {
                  title: "Xe",
                  dataIndex: "modelName",
                  render: (value: string, row) => (
                    <div>
                      <div className="font-semibold">{value}</div>
                      <div className="text-[11px] text-slate-500">{row.trimName ?? "—"}</div>
                    </div>
                  ),
                },
                {
                  title: "VIN",
                  dataIndex: "vin",
                  width: 150,
                  render: (value: string | null) => (value ? <Typography.Text code>{value}</Typography.Text> : "—"),
                },
                { title: "Đại lý", dataIndex: "dealerName", width: 170 },
                {
                  title: "Trạng thái",
                  dataIndex: "status",
                  width: 130,
                  render: (value: string) => <StatusDotChip status={value} label={STATUS_LABELS[value] ?? value} />,
                },
                { title: "Nhập kho", dataIndex: "createdAt", width: 150, render: (value: string) => shortDateTimeVi(value) },
                {
                  title: "Tuổi tồn",
                  dataIndex: "ageDays",
                  align: "right",
                  width: 100,
                  render: (value: number) => (
                    <span className={value >= staleThreshold ? "font-semibold text-red-600" : ""}>{value} ngày</span>
                  ),
                },
                {
                  title: "Giá trị",
                  dataIndex: "valueVnd",
                  align: "right",
                  render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
                },
              ]}
            />
          </Card>

          <Card
            title="Giữ chỗ đang mở"
            size="small"
            extra={
              <Typography.Text type="secondary">
                {formatCount(summary.reservations.held)} đang giữ · {formatCount(summary.reservations.expired)} hết hạn ·{" "}
                {formatCount(summary.reservations.expiringSoon)} sắp hết hạn
              </Typography.Text>
            }
          >
            <Table<HeldReservation>
              size="small"
              rowKey="id"
              loading={loading}
              dataSource={health.heldReservations}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 860 }}
              locale={{ emptyText: <TableEmpty title="Không có lượt giữ chỗ nào" hint="Mọi giữ chỗ đã được chốt hoặc giải phóng." /> }}
              columns={[
                {
                  title: "Đơn hàng",
                  dataIndex: "orderId",
                  render: (value: string) => <Typography.Text code copyable={{ text: value }}>{value.slice(0, 12)}.</Typography.Text>,
                },
                {
                  title: "Xe",
                  dataIndex: "unitModelName",
                  render: (value: string | null, row) => (
                    <div>
                      <div className="font-semibold">{value ?? "Chưa gán xe"}</div>
                      <div className="text-[11px] text-slate-500">{row.unitVin ?? "—"}</div>
                    </div>
                  ),
                },
                {
                  title: "Đơn",
                  dataIndex: "orderStatus",
                  width: 150,
                  render: (value: string) => <StatusDotChip status={value} />,
                },
                {
                  title: "Hết hạn lúc",
                  dataIndex: "expiresAt",
                  width: 160,
                  render: (value: string) => shortDateTimeVi(value),
                },
                {
                  title: "Tình trạng",
                  dataIndex: "state",
                  width: 150,
                  render: (value: HeldReservation["state"]) => (
                    <StatusDotChip status={RESERVATION_STATE[value].tone} label={RESERVATION_STATE[value].label} />
                  ),
                },
                {
                  title: "Còn lại",
                  dataIndex: "minutesUntilExpiry",
                  align: "right",
                  width: 150,
                  render: (value: number) => expiresInLabel(value),
                },
              ]}
            />
          </Card>
        </>
      ) : null}
    </div>
  );
}
