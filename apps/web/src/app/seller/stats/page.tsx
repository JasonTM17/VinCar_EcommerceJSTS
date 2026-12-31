"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Row, Segmented, Skeleton, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import { CHART_PALETTE, compactCount, compactVnd, formatPctVi } from "@/lib/charts";
import {
  resolveAovSeries,
  resolveModelMix,
  resolveSellerRatios,
  toVndNumber,
} from "@/lib/seller-stats";
import type {
  SellerStats,
  SellerStatsModelShare,
  SellerStatsSeriesPoint,
} from "@/lib/seller-stats";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { RoleStatsAiGate } from "@/components/consult/RoleStatsAiGate";
import { sellerStatsPrompts } from "@/lib/role-stats-ai";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { statusLabelVi } from "@/components/admin/antd/StatusTag";
import {
  BarChart,
  ChartLegend,
  DonutChart,
  HorizontalBarList,
  KpiCard,
  LineAreaChart,
} from "@/components/charts";
import type { HorizontalBarRow } from "@/components/charts";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  count,
  monthLabel,
  sellerToken,
  statusTag,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

const WINDOW_OPTIONS = [
  { label: "3 tháng", value: 3 },
  { label: "6 tháng", value: 6 },
  { label: "12 tháng", value: 12 },
  { label: "24 tháng", value: 24 },
];

const STATUS_CHART_COLORS: Record<string, string> = {
  DELIVERED: CHART_PALETTE.emerald,
  DEPOSIT_PAID: CHART_PALETTE.blue,
  ALLOCATED: CHART_PALETTE.cyan,
  PENDING_DEPOSIT: CHART_PALETTE.amber,
  CONFIRMED: CHART_PALETTE.violet,
  CANCELLED: CHART_PALETTE.rose,
};

const SERIES_COLUMNS: TableColumnsType<SellerStatsSeriesPoint> = [
  {
    title: "Tháng",
    dataIndex: "month",
    key: "month",
    render: (month: string) => <Typography.Text strong>{monthLabel(month)}</Typography.Text>,
  },
  { title: "Đơn", dataIndex: "orders", key: "orders", align: "right", render: (v: number) => count(v) },
  { title: "Giá trị giao dịch", dataIndex: "gmvVnd", key: "gmvVnd", align: "right", render: (v: string) => vnd(v) },
  {
    title: "Doanh thu thuần",
    dataIndex: "netRevenueVnd",
    key: "netRevenueVnd",
    align: "right",
    render: (v: string) => <Typography.Text strong>{vnd(v)}</Typography.Text>,
  },
  { title: "Hoa hồng nền tảng", dataIndex: "commissionVnd", key: "commissionVnd", align: "right", render: (v: string) => vnd(v) },
  { title: "Chiết khấu đã chịu", dataIndex: "discountVnd", key: "discountVnd", align: "right", render: (v: string) => vnd(v) },
  { title: "Chi trả đã nhận", dataIndex: "payoutsVnd", key: "payoutsVnd", align: "right", render: (v: string) => vnd(v) },
];

const MODEL_COLUMNS: TableColumnsType<SellerStatsModelShare> = [
  { title: "Mẫu xe", dataIndex: "modelName", key: "modelName", render: (name: string) => <Typography.Text strong>{name}</Typography.Text> },
  { title: "Số đơn", dataIndex: "orders", key: "orders", align: "right", render: (v: number) => count(v) },
  { title: "Giá trị giao dịch", dataIndex: "gmvVnd", key: "gmvVnd", align: "right", render: (v: string) => vnd(v) },
  {
    title: "Tỷ trọng GMV",
    dataIndex: "sharePct",
    key: "sharePct",
    align: "right",
    render: (v: number | null | undefined) => formatPctVi(v),
  },
  {
    title: "Giá trị đơn TB",
    dataIndex: "avgOrderValueVnd",
    key: "avgOrderValueVnd",
    align: "right",
    render: (v: string | undefined) => (v === undefined ? "—" : vnd(v)),
  },
];

export default function SellerStatsPage() {
  return (
    <SellerGuard>
      <SellerStatsContent />
    </SellerGuard>
  );
}

function SellerStatsContent() {
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [months, setMonths] = useState<number>(6);
  const [stats, setStats] = useState<SellerStats | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    try {
      const data = await apiFetch<SellerStats>(
        buildSellingPath("/selling/stats", scopeDealerId, { months }),
        { token: sellerToken() },
      );
      setStats(data);
    } catch (e) {
      setError(apiErrorMessageVi(e));
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId, months]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    if (!stats) return;
    downloadCsvFile(
      `lacviet-hieu-suat-${stats.dealerId}-${months}thang.csv`,
      ["Thang", "Don", "Gia_Tri_Giao_Dich_VND", "Doanh_Thu_Thuan_VND", "Hoa_Hong_VND", "Chiet_Khau_VND", "Chi_Tra_VND"],
      stats.series.map((p) => [p.month, p.orders, p.gmvVnd, p.netRevenueVnd, p.commissionVnd, p.discountVnd, p.payoutsVnd]),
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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Doanh thu &amp; Hiệu suất bán hàng
          </Typography.Title>
          <Typography.Text type="secondary">
            Doanh thu thuần đã trừ chiết khấu đại lý tự chịu; hoa hồng nền tảng và chi trả được đối soát riêng theo tháng.
          </Typography.Text>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="max-w-full overflow-x-auto">
            <Segmented<number>
              aria-label="Khoảng thời gian thống kê"
              options={WINDOW_OPTIONS}
              value={months}
              onChange={(value) => setMonths(value)}
            />
          </div>
          <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={!stats || stats.series.length === 0}>
            Xuất CSV
          </Button>
        </div>
      </div>

      <DealerScopeGate scope={scope} />

      {scope.ready && (
        <RoleStatsAiGate
          endpoint="/consult/seller"
          dealerId={scopeDealerId}
          title="Phân tích AI hiệu suất bán hàng"
          detail="Chỉ dùng đơn, tồn kho, lịch lái thử và khoản chi trả của phạm vi đại lý đang xem."
          prompts={sellerStatsPrompts(months)}
        />
      )}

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

      {loading && !stats ? (
        <Card>
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      ) : stats ? (
        <SellerStatsDashboard stats={stats} />
      ) : (
        !error && (
          <Card>
            <TableEmpty title="Chưa có dữ liệu hiệu suất cho đại lý này." />
          </Card>
        )
      )}

      {stats && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Trạng thái thanh toán: {statusTag("PAID")} là khoản chi trả đã chi, {statusTag("PENDING")} là khoản chi trả chờ duyệt.
        </Typography.Text>
      )}
    </div>
  );
}

function SellerStatsDashboard({ stats }: { stats: SellerStats }) {
  const totals = stats.totals;
  const series = stats.series;
  const labels = series.map((point) => monthLabel(point.month));
  const ratios = resolveSellerRatios(stats);
  const mix = resolveModelMix(stats);
  const aovSeries = resolveAovSeries(stats);
  const comparisons = stats.comparisons;
  const orderCounts = stats.orderCounts;
  const ordersByStatus = stats.ordersByStatus ?? [];
  const payouts = stats.payouts;

  const gmvValues = series.map((point) => toVndNumber(point.gmvVnd));
  const netValues = series.map((point) => toVndNumber(point.netRevenueVnd));
  const commissionValues = series.map((point) => toVndNumber(point.commissionVnd));
  const discountValues = series.map((point) => toVndNumber(point.discountVnd));
  const payoutValues = series.map((point) => toVndNumber(point.payoutsVnd));
  const orderValues = series.map((point) => point.orders);
  const aovValues = aovSeries.map((point) => toVndNumber(point.avgOrderValueVnd));
  const aovLabels = aovSeries.map((point) => monthLabel(point.month));

  const netDelta = comparisons?.netRevenueMoMPct ?? stats.growth?.netRevenueMoMPct ?? null;
  const totalOrders = orderCounts?.all ?? series.reduce((sum, point) => sum + point.orders, 0);

  const statusSlices = ordersByStatus
    .filter((row) => row.orders > 0)
    .map((row) => ({
      label: statusLabelVi(row.status),
      value: row.orders,
      color: STATUS_CHART_COLORS[row.status] ?? CHART_PALETTE.slate,
    }));

  const modelRows: HorizontalBarRow[] = [
    ...mix.models.map((model) => ({
      label: model.modelName,
      value: toVndNumber(model.gmvVnd),
      display: vnd(model.gmvVnd),
      color: CHART_PALETTE.blue,
      sharePct: model.sharePct ?? null,
      hint: `${count(model.orders)} đơn · AOV ${vnd(model.avgOrderValueVnd ?? "0")}`,
    })),
    ...(mix.restOrders > 0 || toVndNumber(mix.restGmvVnd) > 0
      ? [
          {
            label: "Mẫu khác",
            value: toVndNumber(mix.restGmvVnd),
            display: vnd(mix.restGmvVnd),
            color: CHART_PALETTE.slate,
            sharePct: mix.restSharePct,
            hint: `${count(mix.restOrders)} đơn ngoài top ${mix.models.length}`,
          },
        ]
      : []),
  ];

  const paidInWindow = toVndNumber(payouts?.paidInWindowVnd ?? totals.payoutPaidVnd);
  const pendingPayout = toVndNumber(payouts?.pendingVnd);
  const approvedPayout = toVndNumber(payouts?.approvedVnd);
  const payoutSlices = [
    { label: "Đã chi trả trong kỳ", value: paidInWindow, color: CHART_PALETTE.emerald },
    { label: "Chờ duyệt", value: pendingPayout, color: CHART_PALETTE.amber },
    { label: "Đã duyệt chờ chi", value: approvedPayout, color: CHART_PALETTE.cyan },
  ].filter((slice) => slice.value > 0);

  const modelTableData: SellerStatsModelShare[] = mix.models.length > 0 ? mix.models : stats.topModels;

  return (
    <div className="space-y-6">
      <section aria-label="Chỉ số chính" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Doanh thu thuần"
          value={vnd(totals.netRevenueVnd)}
          definition="Giá trị giao dịch sau chiết khấu đại lý."
          deltaPct={netDelta}
          deltaLabel="so với tháng trước (MTD)"
          tone="primary"
          sparkline={netValues}
          sparklineFormatter={compactVnd}
        />
        <KpiCard
          label="Tổng giá trị giao dịch"
          value={vnd(totals.gmvVnd)}
          definition="Tổng giá trị đơn chưa trừ chiết khấu."
          deltaPct={comparisons?.gmvMoMPct}
          deltaLabel="so với tháng trước (MTD)"
          sparkline={gmvValues}
          sparklineFormatter={compactVnd}
        />
        <KpiCard
          label="Đơn hợp lệ"
          value={count(totals.orders)}
          definition="Số đơn không bị hủy trong kỳ."
          deltaPct={comparisons?.ordersMoMPct}
          deltaLabel="so với tháng trước (MTD)"
          sparkline={orderValues}
          sparklineColor={CHART_PALETTE.cyan}
          sparklineFormatter={compactCount}
        />
        <KpiCard
          label="Giá trị đơn TB"
          value={vnd(totals.avgOrderValueVnd)}
          definition="Giá trị giao dịch bình quân mỗi đơn."
          deltaPct={comparisons?.avgOrderValueMoMPct}
          deltaLabel="so với tháng trước (MTD)"
          sparkline={aovValues}
          sparklineColor={CHART_PALETTE.teal}
          sparklineFormatter={compactVnd}
        />
        <KpiCard
          label="Hoa hồng nền tảng"
          value={vnd(totals.commissionVnd)}
          definition="Phí nền tảng tính trên đơn trong kỳ."
          deltaPct={comparisons?.commissionMoMPct}
          deltaLabel="so với tháng trước (MTD)"
          tone="warning"
          sparkline={commissionValues}
          sparklineColor={CHART_PALETTE.amber}
          sparklineFormatter={compactVnd}
        />
        <KpiCard
          label="Chiết khấu đã chịu"
          value={vnd(totals.discountAbsorbedVnd)}
          definition="Phần chiết khấu đại lý chi trả."
          tone="danger"
          sparkline={discountValues}
          sparklineColor={CHART_PALETTE.rose}
          sparklineFormatter={compactVnd}
        />
        <KpiCard
          label="Số dư khả dụng"
          value={vnd(totals.balanceVnd)}
          definition="Số dư đối soát trên sổ cái (ghi có − ghi nợ)."
          tone="success"
        />
        <KpiCard
          label="Chi trả đã nhận"
          value={vnd(totals.payoutPaidVnd)}
          definition="Khoản chi trả trạng thái PAID trong kỳ."
          tone="success"
          sparkline={payoutValues}
          sparklineColor={CHART_PALETTE.emerald}
          sparklineFormatter={compactVnd}
        />
      </section>

      <Card title={`Xu hướng doanh thu ${stats.months} tháng`} size="small">
        <LineAreaChart
          labels={labels}
          ariaLabel={`Xu hướng giá trị giao dịch, doanh thu thuần, hoa hồng, chiết khấu và chi trả theo tháng trong ${stats.months} tháng`}
          height={280}
          valueFormatter={compactVnd}
          axisFormatter={compactVnd}
          series={[
            { label: "Giá trị giao dịch", color: CHART_PALETTE.blue, values: gmvValues },
            { label: "Doanh thu thuần", color: CHART_PALETTE.cyan, values: netValues },
            { label: "Hoa hồng", color: CHART_PALETTE.amber, values: commissionValues },
            { label: "Chiết khấu", color: CHART_PALETTE.rose, values: discountValues },
            { label: "Chi trả đã nhận", color: CHART_PALETTE.emerald, values: payoutValues },
          ]}
        />
      </Card>

      <section aria-label="Biên lợi nhuận và gánh nặng chi phí" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCard
          label="Biên doanh thu thuần"
          value={formatPctVi(ratios.netMarginPct)}
          definition="Doanh thu thuần / giá trị giao dịch."
          tone="primary"
        />
        <KpiCard
          label="Tỷ lệ hoa hồng"
          value={formatPctVi(ratios.commissionPct)}
          definition="Hoa hồng nền tảng / giá trị giao dịch."
          tone="warning"
        />
        <KpiCard
          label="Gánh chiết khấu"
          value={formatPctVi(ratios.discountBurdenPct)}
          definition="Chiết khấu đã chịu / giá trị giao dịch."
          tone="danger"
        />
        <KpiCard
          label="Độ phủ chi trả"
          value={formatPctVi(ratios.payoutCoveragePct)}
          definition="Chi trả đã nhận / doanh thu thuần."
          tone="success"
        />
        <KpiCard
          label="Tỷ lệ hoàn tất giao xe"
          value={formatPctVi(ratios.completionRatePct)}
          definition="Đơn đã giao xe / đơn không hủy."
        />
        <KpiCard
          label="Tỷ lệ hủy đơn"
          value={formatPctVi(ratios.cancelRatePct)}
          definition="Đơn đã hủy / tổng đơn phát sinh trong kỳ."
          tone="danger"
        />
      </section>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={10}>
          <Card
            title="Cơ cấu đơn hàng theo trạng thái"
            size="small"
            extra={<Typography.Text type="secondary">{count(totalOrders)} đơn trong kỳ</Typography.Text>}
          >
            <DonutChart
              slices={statusSlices}
              centerValue={count(totalOrders)}
              centerLabel="đơn"
              valueFormatter={(value) => `${count(value)} đơn`}
              ariaLabel="Cơ cấu đơn hàng theo trạng thái"
              emptyTitle="Chưa có đơn hàng nào trong khoảng thời gian này."
            />
          </Card>
        </Col>
        <Col xs={24} lg={14}>
          <Card
            title="Hoa hồng & chiết khấu theo tháng"
            size="small"
            extra={<Typography.Text type="secondary">Đơn vị: VND</Typography.Text>}
          >
            <BarChart
              categories={labels}
              ariaLabel="Hoa hồng nền tảng và chiết khấu đại lý chịu theo tháng"
              valueFormatter={compactVnd}
              axisFormatter={compactVnd}
              series={[
                { label: "Hoa hồng nền tảng", color: CHART_PALETTE.amber, values: commissionValues },
                { label: "Chiết khấu đã chịu", color: CHART_PALETTE.rose, values: discountValues },
              ]}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title="Top mẫu xe đóng góp doanh số" size="small">
            <HorizontalBarList
              rows={modelRows}
              ranked
              maxValue={toVndNumber(mix.totalGmvVnd) || undefined}
              valueFormatter={compactVnd}
              ariaLabel="Mẫu xe đóng góp doanh số theo giá trị giao dịch"
              emptyTitle="Chưa có đơn nào trong khoảng thời gian này."
              emptyHint="Mẫu xe bán chạy sẽ xuất hiện khi phát sinh đơn hàng trong kỳ."
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            title="Chi trả đã nhận & còn tồn"
            size="small"
            extra={<Typography.Text type="secondary">Tồn: {vnd(payouts?.outstandingVnd ?? "0")}</Typography.Text>}
          >
            <DonutChart
              slices={payoutSlices}
              centerValue={compactVnd(paidInWindow + pendingPayout + approvedPayout)}
              centerLabel="Tổng chi trả"
              valueFormatter={compactVnd}
              ariaLabel="Chi trả đã nhận trong kỳ và các khoản còn tồn"
              emptyTitle="Chưa có khoản chi trả nào."
            />
            {payouts ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                <ChartLegend
                  items={[
                    { label: `Chờ duyệt (${count(payouts.pendingCount)})`, color: CHART_PALETTE.amber },
                    { label: `Đã duyệt (${count(payouts.approvedCount)})`, color: CHART_PALETTE.cyan },
                  ]}
                />
              </div>
            ) : null}
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title="Giá trị đơn trung bình theo tháng" size="small">
            <LineAreaChart
              labels={aovLabels}
              ariaLabel="Xu hướng giá trị đơn trung bình theo tháng"
              height={220}
              valueFormatter={compactVnd}
              axisFormatter={compactVnd}
              series={[{ label: "Giá trị đơn TB", color: CHART_PALETTE.teal, values: aovValues }]}
            />
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card title="Số đơn theo tháng" size="small">
            <BarChart
              categories={labels}
              ariaLabel="Số đơn hợp lệ theo tháng"
              height={220}
              valueFormatter={(value) => `${count(value)} đơn`}
              axisFormatter={compactCount}
              series={[{ label: "Số đơn", color: CHART_PALETTE.blue, values: orderValues }]}
            />
          </Card>
        </Col>
      </Row>

      <Card title={`Bảng kê chi tiết ${stats.months} tháng`} size="small">
        <Table<SellerStatsSeriesPoint>
          rowKey="month"
          size="small"
          columns={SERIES_COLUMNS}
          dataSource={stats.series}
          pagination={false}
          sticky
          scroll={{ x: 920, y: 420 }}
          locale={{
            emptyText: <TableEmpty title="Chưa có doanh thu trong khoảng thời gian này." />,
          }}
        />
      </Card>

      <Card title="Mẫu xe bán chạy" size="small">
        <Table<SellerStatsModelShare>
          rowKey="modelId"
          size="small"
          columns={MODEL_COLUMNS}
          dataSource={modelTableData}
          pagination={false}
          sticky
          scroll={{ x: 720 }}
          locale={{
            emptyText: <TableEmpty title="Chưa có đơn nào trong khoảng thời gian này." />,
          }}
        />
      </Card>
    </div>
  );
}
