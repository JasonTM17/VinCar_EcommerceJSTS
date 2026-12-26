"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Row, Segmented, Skeleton, Statistic, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  monthLabel,
  sellerToken,
  statusTag,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

type SellerStatsSeriesPoint = {
  month: string;
  orders: number;
  gmvVnd: string;
  netRevenueVnd: string;
  commissionVnd: string;
  discountVnd: string;
  payoutsVnd: string;
};

type SellerStats = {
  dealerId: string;
  months: number;
  totals: {
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    discountAbsorbedVnd: string;
    avgOrderValueVnd: string;
    payoutPaidVnd: string;
    balanceVnd: string;
  };
  growth: { netRevenueMoMPct: number | null };
  series: SellerStatsSeriesPoint[];
  topModels: Array<{ modelId: string; modelName: string; orders: number; gmvVnd: string }>;
};

const WINDOW_OPTIONS = [
  { label: "3 tháng", value: 3 },
  { label: "6 tháng", value: 6 },
  { label: "12 tháng", value: 12 },
  { label: "24 tháng", value: 24 },
];

const SERIES_COLUMNS: TableColumnsType<SellerStatsSeriesPoint> = [
  {
    title: "Tháng",
    dataIndex: "month",
    key: "month",
    render: (month: string) => <Typography.Text strong>{monthLabel(month)}</Typography.Text>,
  },
  { title: "Đơn", dataIndex: "orders", key: "orders", align: "right" },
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

const TOP_MODEL_COLUMNS: TableColumnsType<SellerStats["topModels"][number]> = [
  { title: "Mẫu xe", dataIndex: "modelName", key: "modelName", render: (name: string) => <Typography.Text strong>{name}</Typography.Text> },
  { title: "Số đơn", dataIndex: "orders", key: "orders", align: "right" },
  { title: "Giá trị giao dịch", dataIndex: "gmvVnd", key: "gmvVnd", align: "right", render: (v: string) => vnd(v) },
];

export default function SellerStatsPage() {
  return (
    <SellerGuard>
      <SellerStatsContent />
    </SellerGuard>
  );
}

function GrowthTag({ pct }: { pct: number | null }) {
  if (pct === null) return <Tag>Chưa có kỳ trước</Tag>;
  const positive = pct >= 0;
  return (
    <Tag color={positive ? "green" : "red"}>
      {positive ? "+" : ""}
      {pct.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}% so với tháng trước
    </Tag>
  );
}

/** VND strings are far below 2^53, so Number() is exact here; 0 base -> null. */
function ratio(part: string, base: string): number | null {
  const baseVnd = Number(base);
  if (!Number.isFinite(baseVnd) || baseVnd === 0) return null;
  return (Number(part) / baseVnd) * 100;
}

function pct(value: number | null): string {
  return value === null ? "—" : `${value.toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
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
            Doanh thu thuần đã trừ hoa hồng nền tảng và chiết khấu đại lý tự chịu, theo tháng.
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
        <>
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Doanh thu thuần" value={vnd(stats.totals.netRevenueVnd)} styles={{ content: { color: "#003F87" } }} />
                <div style={{ marginTop: 8 }}>
                  <GrowthTag pct={stats.growth.netRevenueMoMPct} />
                </div>
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Tổng giá trị giao dịch" value={vnd(stats.totals.gmvVnd)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Hoa hồng nền tảng" value={vnd(stats.totals.commissionVnd)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Số dư khả dụng" value={vnd(stats.totals.balanceVnd)} styles={{ content: { color: "#166534" } }} />
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Đơn hoàn tất" value={stats.totals.orders.toLocaleString("vi-VN")} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Giá trị đơn TB" value={vnd(stats.totals.avgOrderValueVnd)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Chiết khấu đã chịu" value={vnd(stats.totals.discountAbsorbedVnd)} />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic title="Chi trả đã nhận" value={vnd(stats.totals.payoutPaidVnd)} />
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic
                  title="Tỷ lệ hoa hồng trên giá trị giao dịch"
                  value={pct(ratio(stats.totals.commissionVnd, stats.totals.gmvVnd))}
                  styles={{ content: { fontSize: 20 } }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic
                  title="Gánh chiết khấu trên giá trị giao dịch"
                  value={pct(ratio(stats.totals.discountAbsorbedVnd, stats.totals.gmvVnd))}
                  styles={{ content: { fontSize: 20 } }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic
                  title="Biên doanh thu thuần"
                  value={pct(ratio(stats.totals.netRevenueVnd, stats.totals.gmvVnd))}
                  styles={{ content: { fontSize: 20, color: "#003F87" } }}
                />
              </Card>
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <Card size="small">
                <Statistic
                  title="Độ phủ chi trả (đã nhận/doanh thu thuần)"
                  value={pct(ratio(stats.totals.payoutPaidVnd, stats.totals.netRevenueVnd))}
                  styles={{ content: { fontSize: 20, color: "#166534" } }}
                />
              </Card>
            </Col>
          </Row>

          <Card title={`Chuỗi ${stats.months} tháng`} size="small">
            <Table<SellerStatsSeriesPoint>
              rowKey="month"
              size="small"
              columns={SERIES_COLUMNS}
              dataSource={stats.series}
              pagination={false}
              scroll={{ x: 760 }}
              locale={{
                emptyText: <TableEmpty title="Chưa có doanh thu trong khoảng thời gian này." />,
              }}
            />
          </Card>

          <Card title="Mẫu xe bán chạy" size="small">
            <Table
              rowKey="modelId"
              size="small"
              columns={TOP_MODEL_COLUMNS}
              dataSource={stats.topModels}
              pagination={false}
              scroll={{ x: 520 }}
              locale={{
                emptyText: <TableEmpty title="Chưa có đơn nào trong khoảng thời gian này." />,
              }}
            />
          </Card>
        </>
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
