"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Col,
  Progress,
  Row,
  Segmented,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableColumnsType } from "antd";
import {
  AccountBookOutlined,
  CalendarOutlined,
  DownloadOutlined,
  HourglassOutlined,
  PercentageOutlined,
  RiseOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import { RoleConsultGate } from "@/components/consult/RoleConsultGate";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { DeltaPctChip } from "@/components/finance/StatDeltaCard";
import { CHART_PALETTE, compactVnd } from "@/lib/charts";
import { resolveModelMix, toVndNumber } from "@/lib/seller-stats";
import type { SellerStats } from "@/lib/seller-stats";
import {
  DonutChart,
  HorizontalBarList,
  KpiCard,
  LineAreaChart,
} from "@/components/charts";
import type { HorizontalBarRow, KpiCardProps, LineChartSeries } from "@/components/charts";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  type MonthlyRevenue,
  type SellerOverview,
  type SellerOverviewOrder,
  type SellerTestDrive,
  TEST_DRIVE_MODE_LABEL,
  buildSellingPath,
  count,
  formatDate,
  formatDateTime,
  monthLabel,
  sellerToken,
  shortId,
  statusTag,
  testDriveHomeAddressLine,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

const RECENT_ORDER_COLUMNS: TableColumnsType<SellerOverviewOrder> = [
  {
    title: "Mã đơn",
    dataIndex: "id",
    key: "id",
    render: (id: string) => <Typography.Text code>{shortId(id)}</Typography.Text>,
  },
  {
    title: "Trạng thái",
    dataIndex: "status",
    key: "status",
    render: (status: string) => statusTag(status),
  },
  {
    title: "Giá trị",
    dataIndex: "amountVnd",
    key: "amountVnd",
    align: "right",
    render: (value: string) => <Typography.Text strong>{vnd(value)}</Typography.Text>,
  },
  {
    title: "Giảm giá",
    dataIndex: "discountVnd",
    key: "discountVnd",
    align: "right",
    render: (value: string) => vnd(value),
  },
  {
    title: "Ngày tạo",
    dataIndex: "createdAt",
    key: "createdAt",
    render: (value: string) => formatDateTime(value),
  },
];

const REVENUE_COLUMNS: TableColumnsType<MonthlyRevenue> = [
  {
    title: "Tháng",
    dataIndex: "month",
    key: "month",
    render: (month: string) => <Typography.Text strong>{monthLabel(month)}</Typography.Text>,
  },
  {
    title: "Đơn hàng",
    dataIndex: "orders",
    key: "orders",
    align: "right",
    render: (value: number) => count(value),
  },
  {
    title: "Giá trị giao dịch",
    dataIndex: "gmvVnd",
    key: "gmvVnd",
    align: "right",
    render: (value: string) => <Typography.Text strong>{vnd(value)}</Typography.Text>,
  },
  {
    title: "Doanh thu thuần",
    dataIndex: "netRevenueVnd",
    key: "netRevenueVnd",
    align: "right",
    render: (value: string) => vnd(value),
  },
  {
    title: "Hoa hồng",
    dataIndex: "commissionVnd",
    key: "commissionVnd",
    align: "right",
    render: (value: string) => vnd(value),
  },
];

const MONTHS_OPTIONS = [
  { label: "3 tháng", value: 3 },
  { label: "6 tháng", value: 6 },
  { label: "12 tháng", value: 12 },
  { label: "24 tháng", value: 24 },
];

export default function SellerOverviewPage() {
  return (
    <SellerGuard>
      <SellerOverviewContent />
    </SellerGuard>
  );
}

function SellerOverviewContent() {
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [months, setMonths] = useState<number>(6);
  const [overview, setOverview] = useState<SellerOverview | null>(null);
  const [revenue, setRevenue] = useState<MonthlyRevenue[]>([]);
  const [testDrives, setTestDrives] = useState<SellerTestDrive[]>([]);
  const [stats, setStats] = useState<SellerStats | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setError("");
    const auth = { token: sellerToken() };
    try {
      const [o, r, t] = await Promise.all([
        apiFetch<SellerOverview>(buildSellingPath("/selling/overview", scopeDealerId), auth),
        apiFetch<MonthlyRevenue[]>(buildSellingPath("/selling/revenue", scopeDealerId, { months }), auth),
        apiFetch<SellerTestDrive[]>(buildSellingPath("/selling/test-drives", scopeDealerId), auth),
      ]);
      setOverview(o);
      setRevenue(r);
      setTestDrives(t);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    }
  }, [scope.ready, scopeDealerId, months]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadStats = useCallback(async () => {
    if (!scope.ready) return;
    try {
      const s = await apiFetch<SellerStats>(
        buildSellingPath("/selling/stats", scopeDealerId, { months }),
        { token: sellerToken() },
      );
      setStats(s);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    }
  }, [scope.ready, scopeDealerId, months]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const gmvNum = Number(overview?.money.gmvVnd ?? 0);
  const commNum = Number(overview?.money.commissionVnd ?? 0);
  const effectiveTakeRate = gmvNum > 0
    ? new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format((commNum / gmvNum) * 100)
    : "0,00";

  const statsSeriesSafe = Array.isArray(stats?.series) ? stats.series : [];
  const kpiCards: KpiCardProps[] = overview
    ? [
        {
          label: "Tổng giá trị giao dịch",
          value: vnd(overview.money.gmvVnd),
          definition: `${count(overview.orders.total)} đơn tổng`,
          icon: <RiseOutlined />,
          sparkline: statsSeriesSafe.map((row) => toVndNumber(row.gmvVnd)),
          sparklineColor: CHART_PALETTE.blue,
        },
        {
          label: "Doanh thu thuần",
          value: vnd(overview.money.netRevenueVnd),
          definition: "Sau chiết khấu & mã giảm giá",
          icon: <WalletOutlined />,
          tone: "primary" as const,
          deltaPct: stats?.growth?.netRevenueMoMPct ?? null,
          deltaLabel: "so với tháng trước (MTD)",
          sparkline: statsSeriesSafe.map((row) => toVndNumber(row.netRevenueVnd)),
          sparklineColor: CHART_PALETTE.cyan,
        },
        {
          label: "Hoa hồng nền tảng",
          value: vnd(overview.money.commissionVnd),
          definition: `Tỷ lệ hoa hồng ~ ${effectiveTakeRate}%`,
          icon: <PercentageOutlined />,
          tone: "warning" as const,
          sparkline: statsSeriesSafe.map((row) => toVndNumber(row.commissionVnd)),
          sparklineColor: CHART_PALETTE.amber,
        },
        {
          label: "Số dư khả dụng",
          value: vnd(overview.money.balanceVnd),
          definition: "Số dư đối soát trên sổ cái",
          icon: <AccountBookOutlined />,
          tone: "success" as const,
        },
        {
          label: "Chi trả đang chờ",
          value: vnd(overview.money.pendingPayoutsVnd),
          definition: `${count(overview.testDrives.upcoming)} lái thử sắp tới`,
          icon: <HourglassOutlined />,
        },
      ]
    : [];

  const totalOrders = overview?.orders.total ?? 0;
  const pendingOrders = overview?.orders.byStatus.PENDING_DEPOSIT ?? 0;
  const depositPaidOrders = overview?.orders.depositPaid ?? 0;
  const deliveredOrders = overview?.orders.delivered ?? 0;
  const cancelledOrders = overview?.orders.cancelled ?? 0;
  const depositRate = totalOrders > 0 ? Math.round(((depositPaidOrders + deliveredOrders) / totalOrders) * 100) : 0;
  const deliveryRate = totalOrders > 0 ? Math.round((deliveredOrders / totalOrders) * 100) : 0;
  const cancelRate = totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 100) : 0;

  const inventoryEntries: Array<{ key: string; label: string; countVal: number; color: string }> = overview
    ? [
        { key: "IN_STOCK", label: "Sẵn kho", countVal: overview.inventory.inStock, color: "#10b981" },
        { key: "RESERVED", label: "Đang giữ chỗ", countVal: overview.inventory.reserved, color: "#f59e0b" },
        { key: "ALLOCATED", label: "Đã gắn VIN", countVal: overview.inventory.allocated, color: "#3b82f6" },
        { key: "IN_TRANSIT", label: "Đang vận chuyển", countVal: overview.inventory.inTransit, color: "#06b6d4" },
        { key: "PREORDER", label: "Đặt trước", countVal: overview.inventory.preorder, color: "#8b5cf6" },
        { key: "SOLD", label: "Đã giao", countVal: overview.inventory.sold, color: "#64748b" },
      ]
    : [];
  const inventoryTotal = inventoryEntries.reduce((sum, item) => sum + item.countVal, 0);

  const inventorySlices = inventoryEntries
    .filter((item) => item.countVal > 0)
    .map((item) => ({ label: item.label, value: item.countVal, color: item.color }));

  const statsTotals = stats?.totals;
  const statsSeries = Array.isArray(stats?.series) ? stats.series : [];
  const trendData: LineChartSeries[] = [
    {
      label: "Giá trị giao dịch",
      color: CHART_PALETTE.blue,
      values: statsSeries.map((row) => toVndNumber(row.gmvVnd)),
    },
    {
      label: "Doanh thu thuần",
      color: CHART_PALETTE.cyan,
      values: statsSeries.map((row) => toVndNumber(row.netRevenueVnd)),
    },
    {
      label: "Hoa hồng",
      color: CHART_PALETTE.amber,
      values: statsSeries.map((row) => toVndNumber(row.commissionVnd)),
    },
  ];
  const trendLabels = statsSeries.map((row) => monthLabel(row.month));

  const modelMix = stats ? resolveModelMix(stats) : null;
  const topModelRows: HorizontalBarRow[] = modelMix
    ? [
        ...modelMix.models.slice(0, 5).map((model) => ({
          label: model.modelName ?? "—",
          value: toVndNumber(model.gmvVnd ?? "0"),
          display: compactVnd(toVndNumber(model.gmvVnd ?? "0")),
          color: CHART_PALETTE.blue,
          sharePct: model.sharePct ?? null,
          hint: `${count(Number(model.orders ?? 0))} đơn · ${vnd(model.gmvVnd ?? "0")} · AOV ${vnd(model.avgOrderValueVnd ?? "0")}`,
        })),
        ...(modelMix.models.length > 0 && (modelMix.restOrders > 0 || toVndNumber(modelMix.restGmvVnd) > 0)
          ? [
              {
                label: "Mẫu khác",
                value: toVndNumber(modelMix.restGmvVnd),
                display: compactVnd(toVndNumber(modelMix.restGmvVnd)),
                color: CHART_PALETTE.slate,
                sharePct: modelMix.restSharePct,
                hint: `${count(modelMix.restOrders)} đơn ngoài top ${Math.min(5, modelMix.models.length)}`,
              },
            ]
          : []),
      ]
    : [];
  const statsTiles: Array<[string, string]> = statsTotals
    ? [
        [`Giá trị giao dịch (${months}T)`, vnd(statsTotals.gmvVnd ?? "0")],
        [`Doanh thu thuần (${months}T)`, vnd(statsTotals.netRevenueVnd ?? "0")],
        ["Hoa hồng nền tảng", vnd(statsTotals.commissionVnd ?? "0")],
        ["Chiết khấu hấp thụ", vnd(statsTotals.discountAbsorbedVnd ?? "0")],
        ["Chi trả đã nhận", vnd(statsTotals.payoutPaidVnd ?? "0")],
        ["Số dư đối soát", vnd(statsTotals.balanceVnd ?? "0")],
        ["Giá trị đơn trung bình", vnd(statsTotals.avgOrderValueVnd ?? "0")],
        [`Đơn trong ${months} tháng`, count(statsTotals.orders ?? 0)],
      ]
    : [];

  const handleExportMonthlyCsv = () => {
    if (!revenue.length && !statsSeries.length) return;
    const rows: Array<Array<string | number>> = statsSeries.length
      ? statsSeries.map((row) => [
          row.month,
          row.orders,
          row.gmvVnd,
          row.netRevenueVnd,
          row.commissionVnd,
          row.discountVnd,
          row.payoutsVnd,
        ])
      : revenue.map((row) => [
          row.month,
          row.orders,
          row.gmvVnd,
          row.netRevenueVnd,
          row.commissionVnd,
          "0",
          "0",
        ]);
    downloadCsvFile(
      `lacviet-dealer-stats-${overview?.dealer.id ?? "showroom"}-${months}m.csv`,
      ["Thang", "So_Don", "Gia_Tri_Giao_Dich_VND", "Doanh_Thu_Netto_VND", "Hoa_Hong_VND", "Chiet_Khau_VND", "Chi_Tra_VND"],
      rows,
    );
  };

  if (isSellerScopeBlocked(scope)) {
    return (
      <div className="space-y-6">
        <DealerScopeGate scope={scope} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <RoleConsultGate
        title="Tư vấn showroom"
        detail="Chỉ dùng đơn, kho, lịch lái thử và khoản chi trả của showroom đang chọn."
        endpoint="/consult/seller"
        dealerId={scope.needsManagerScope ? scope.dealerId : null}
        prompts={["Đơn nào đang chờ xử lý?", "Kho còn bao nhiêu xe?", "Khoản chi trả đang chờ là bao nhiêu?"]}
      />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Trung tâm Chỉ số Bán hàng Showroom
          </Typography.Title>
          <Typography.Text type="secondary">
            {overview ? (
              <>
                Showroom:{" "}
                <Typography.Text strong style={{ color: "#003F87" }}>
                  {overview.dealer.name}
                </Typography.Text>{" "}
                · {overview.dealer.city}
              </>
            ) : (
              "Theo dõi hiệu suất kinh doanh, phễu chuyển đổi và đối soát đại lý theo thời gian thực."
            )}
          </Typography.Text>
        </div>

        <Space wrap>
          <div className="max-w-full overflow-x-auto">
            <Segmented
              aria-label="Khoảng thời gian thống kê"
              options={MONTHS_OPTIONS}
              value={months}
              onChange={(val) => setMonths(Number(val))}
            />
          </div>
          <Button
            icon={<DownloadOutlined />}
            onClick={handleExportMonthlyCsv}
            disabled={!revenue.length && !statsSeries.length}
          >
            Xuất CSV doanh thu
          </Button>
        </Space>
      </div>

      <DealerScopeGate scope={scope} />

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {!overview && !error && (
        <div className="space-y-6" aria-busy="true" aria-label="Đang tải dữ liệu">
          <Row gutter={[16, 16]}>
            {Array.from({ length: 5 }, (_, index) => (
              <Col key={index} xs={24} sm={12} md={8}>
                <Card>
                  <Skeleton active title={{ width: "40%" }} paragraph={{ rows: 1 }} />
                </Card>
              </Col>
            ))}
          </Row>
          <Card>
            <Skeleton active title={{ width: 180 }} paragraph={{ rows: 4 }} />
          </Card>
        </div>
      )}

      {overview && (
        <>
          <section aria-label="Chỉ số chính" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            {kpiCards.map((card) => (
              <KpiCard
                key={card.label}
                label={card.label}
                value={card.value}
                definition={card.definition}
                icon={card.icon}
                tone={card.tone}
                deltaPct={card.deltaPct}
                deltaLabel={card.deltaLabel}
                sparkline={card.sparkline}
                sparklineColor={card.sparklineColor}
                sparklineFormatter={compactVnd}
              />
            ))}
          </section>

          {/* Sales Conversion Funnel & Inventory Health */}
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card
                title="Phễu chuyển đổi & Hiệu suất đơn hàng"
                extra={<Tag color="blue">{count(totalOrders)} đơn lũy kế</Tag>}
              >
                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Tỷ lệ đã đặt cọc + bàn giao</span>
                      <strong>{depositRate}% ({count(depositPaidOrders + deliveredOrders)}/{count(totalOrders)})</strong>
                    </div>
                    <Progress percent={depositRate} strokeColor="#0066CC" showInfo={false} size="small" />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Tỷ lệ hoàn tất bàn giao xe</span>
                      <strong>{deliveryRate}% ({count(deliveredOrders)} xe)</strong>
                    </div>
                    <Progress percent={deliveryRate} strokeColor="#10b981" showInfo={false} size="small" />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Tỷ lệ đơn bị hủy</span>
                      <strong>{cancelRate}% ({count(cancelledOrders)} đơn)</strong>
                    </div>
                    <Progress percent={cancelRate} strokeColor="#ef4444" showInfo={false} size="small" />
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-2 text-xs">
                  <Tag color="gold">Chờ cọc: {count(pendingOrders)}</Tag>
                  <Tag color="blue">Đã cọc: {count(depositPaidOrders)}</Tag>
                  <Tag color="green">Đã giao: {count(deliveredOrders)}</Tag>
                  <Tag color="red">Đã huỷ: {count(cancelledOrders)}</Tag>
                </div>
              </Card>
            </Col>

            <Col xs={24} lg={12}>
              <Card
                title="Cơ cấu kho xe Showroom"
                extra={
                  overview.inventory.inStock === 0 ? (
                    <Tag color="warning">Hết xe sẵn giao</Tag>
                  ) : (
                    <Tag color="green">{count(overview.inventory.inStock)} xe sẵn sàng</Tag>
                  )
                }
              >
                <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginBottom: 12 }}>
                  Tổng quy mô kho ghi nhận: <strong>{count(inventoryTotal)}</strong> xe ·{" "}
                  Lịch lái thử: <strong>{count(overview.testDrives.upcoming)}</strong> sắp tới /{" "}
                  <strong>{count(overview.testDrives.total)}</strong> tổng
                </Typography.Paragraph>
                <div className="mb-4">
                  <DonutChart
                    slices={inventorySlices}
                    size={150}
                    thickness={24}
                    centerValue={count(inventoryTotal)}
                    centerLabel="xe"
                    valueFormatter={(value) => `${count(value)} xe`}
                    ariaLabel="Cơ cấu kho xe Showroom theo trạng thái"
                    emptyTitle="Chưa có xe trong kho."
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {inventoryEntries.map((item) => (
                    <div key={item.key} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                        {item.label}
                      </span>
                      <strong className="mt-1 block text-base font-extrabold text-slate-900">
                        {count(item.countVal)}
                      </strong>
                    </div>
                  ))}
                </div>
              </Card>
            </Col>
          </Row>

          {/* Financial Analytics + Interactive Trend Chart */}
          <Card
            title={`Phân tích tài chính (${months} tháng)`}
            extra={
              stats ? (
                <Space>
                  <DeltaPctChip deltaPct={stats.growth?.netRevenueMoMPct ?? null} />
                  <Typography.Text type="secondary">
                    Doanh thu thuần theo tháng
                  </Typography.Text>
                </Space>
              ) : (
                <Typography.Text type="secondary">{months} tháng gần nhất</Typography.Text>
              )
            }
          >
            {!stats ? (
              error ? (
                <Alert
                  type="error"
                  showIcon
                  title="Không tải được thống kê tài chính."
                  action={
                    <Button size="small" onClick={() => void loadStats()}>
                      Thử lại
                    </Button>
                  }
                />
              ) : (
                <div aria-busy="true" aria-label="Đang tải thống kê tài chính">
                  <Skeleton active title={{ width: "30%" }} paragraph={{ rows: 6 }} />
                </div>
              )
            ) : (
              <>
                <Row gutter={[16, { xs: 16, sm: 20 }]}>
                  {statsTiles.map(([label, value]) => (
                    <Col key={label} xs={12} md={6}>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                        <Typography.Text type="secondary" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>
                          {label}
                        </Typography.Text>
                        <div className="mt-1 text-base font-extrabold text-slate-900">{value}</div>
                      </div>
                    </Col>
                  ))}
                </Row>
                <Row gutter={[20, 20]} style={{ marginTop: 24 }}>
                  <Col xs={24} lg={14}>
                    <Typography.Text strong style={{ display: "block", marginBottom: 8 }}>
                      Xu hướng giá trị giao dịch · doanh thu thuần · hoa hồng (dùng phím mũi tên để xem từng tháng)
                    </Typography.Text>
                    <LineAreaChart
                      labels={trendLabels}
                      series={trendData}
                      height={240}
                      valueFormatter={compactVnd}
                      axisFormatter={compactVnd}
                      ariaLabel={`Xu hướng giá trị giao dịch, doanh thu thuần và hoa hồng trong ${months} tháng`}
                      emptyTitle="Chưa có dữ liệu tài chính trong khoảng thời gian này."
                    />
                  </Col>
                  <Col xs={24} lg={10}>
                    <Typography.Text strong style={{ display: "block", marginBottom: 8 }}>
                      Top mẫu xe đóng góp doanh số
                    </Typography.Text>
                    <HorizontalBarList
                      rows={topModelRows}
                      ranked
                      maxValue={modelMix ? toVndNumber(modelMix.totalGmvVnd) || undefined : undefined}
                      valueFormatter={compactVnd}
                      ariaLabel="Mẫu xe đóng góp doanh số theo giá trị giao dịch"
                      emptyTitle="Chưa có dữ liệu mẫu xe."
                      emptyHint="Mẫu xe bán chạy sẽ xuất hiện khi phát sinh đơn hàng trong kỳ."
                    />
                  </Col>
                </Row>
              </>
            )}
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={15}>
              <Card
                title="Đơn hàng gần đây"
                extra={<Typography.Text type="secondary">Mới nhất của Showroom</Typography.Text>}
              >
                <Table<SellerOverviewOrder>
                  rowKey="id"
                  columns={RECENT_ORDER_COLUMNS}
                  dataSource={overview.recentOrders}
                  pagination={{ pageSize: 8, hideOnSinglePage: true }}
                  scroll={{ x: 600 }}
                  locale={{
                    emptyText: (
                      <TableEmpty
                        title="Chưa có đơn hàng nào."
                        hint="Đơn hàng mới từ khách hàng sẽ xuất hiện tại đây."
                      />
                    ),
                  }}
                />
              </Card>
            </Col>
            <Col xs={24} lg={9}>
              <Card
                title="Lái thử sắp tới"
                extra={<Tag color="cyan">{count(testDrives.length)} lịch hẹn</Tag>}
              >
                {testDrives.length === 0 ? (
                  <TableEmpty
                    title="Chưa có lịch lái thử nào sắp tới."
                    hint="Lịch hẹn lái thử mới của khách hàng sẽ xuất hiện tại đây."
                  />
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {testDrives.map((drive, index) => {
                      const mode = drive.deliveryMode ?? "AT_DEALER";
                      const homeLine = mode === "AT_HOME" ? testDriveHomeAddressLine(drive) : "";
                      return (
                        <li key={`${drive.slot.date}-${drive.slot.startTime}-${index}`} className="py-3 first:pt-0 last:pb-0">
                          <div className="flex w-full flex-wrap items-center justify-between gap-2">
                            <Space>
                              <CalendarOutlined style={{ color: "#0066CC" }} />
                              <Typography.Text strong>
                                {formatDate(drive.slot.date)} · {drive.slot.startTime}
                              </Typography.Text>
                              <Tag color={mode === "AT_HOME" ? "geekblue" : "default"}>
                                {TEST_DRIVE_MODE_LABEL[mode] ?? mode}
                              </Tag>
                            </Space>
                            <Typography.Text type="secondary">{drive.user.name}</Typography.Text>
                          </div>
                          {mode === "AT_HOME" && (
                            <Typography.Text type="secondary" className="mt-1 block text-xs">
                              {homeLine
                                ? `Địa chỉ nhận xe: ${homeLine}`
                                : "Khách đăng ký lái thử tại nhà nhưng chưa có địa chỉ — liên hệ khách để xác nhận."}
                            </Typography.Text>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </Col>
          </Row>

          <Card
            title="Bảng kê doanh thu theo tháng"
            extra={<Typography.Text type="secondary">{months} tháng gần nhất</Typography.Text>}
          >
            <Table<MonthlyRevenue>
              rowKey="month"
              columns={REVENUE_COLUMNS}
              dataSource={revenue}
              pagination={false}
              scroll={{ x: 640 }}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có dữ liệu doanh thu."
                    hint="Doanh thu sẽ được ghi nhận sau khi bạn có đơn hàng đầu tiên."
                  />
                ),
              }}
            />
          </Card>
        </>
      )}
    </div>
  );
}
