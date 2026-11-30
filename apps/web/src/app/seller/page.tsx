"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  Alert,
  Avatar,
  Card,
  Col,
  Empty,
  List,
  Row,
  Skeleton,
  Space,
  Statistic,
  Table,
  Typography,
} from "antd";
import type { TableColumnsType } from "antd";
import {
  AccountBookOutlined,
  CalendarOutlined,
  HourglassOutlined,
  PercentageOutlined,
  RiseOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { DeltaPctChip } from "@/components/finance/StatDeltaCard";
import { MiniBarChart } from "@/components/finance/MiniBarChart";
import {
  type MonthlyRevenue,
  type SellerOverview,
  type SellerOverviewOrder,
  type SellerTestDrive,
  count,
  formatDate,
  formatDateTime,
  monthLabel,
  sellerToken,
  shortId,
  statusTag,
  vnd,
} from "@/app/seller/_shared";

/** GET /selling/stats?months=6 — money as strings, pct as numbers-or-null. */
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
  series: Array<{
    month: string;
    orders: number;
    gmvVnd: string;
    netRevenueVnd: string;
    commissionVnd: string;
    discountVnd: string;
    payoutsVnd: string;
  }>;
  topModels: Array<{
    modelId: string;
    modelName: string;
    orders: number;
    gmvVnd: string;
  }>;
};

/** KPI card: uppercase label, formatted money value, antd icon. */
type KpiCard = { label: string; value: string; icon: ReactNode };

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
    title: "GMV",
    dataIndex: "gmvVnd",
    key: "gmvVnd",
    align: "right",
    render: (value: string) => <Typography.Text strong>{vnd(value)}</Typography.Text>,
  },
  {
    title: "Doanh thu netto",
    dataIndex: "netRevenueVnd",
    key: "netRevenueVnd",
    align: "right",
    render: (value: string) => vnd(value),
  },
];

/** Shared empty state (antd Empty): bold title + one-line secondary hint. */
function EmptyHint({ title, hint }: { title: string; hint?: string }) {
  return (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={
        <>
          <div style={{ fontWeight: 600 }}>{title}</div>
          {hint ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {hint}
            </Typography.Text>
          ) : null}
        </>
      }
    />
  );
}

export default function SellerOverviewPage() {
  return (
    <SellerGuard>
      <SellerOverviewContent />
    </SellerGuard>
  );
}

function SellerOverviewContent() {
  const [overview, setOverview] = useState<SellerOverview | null>(null);
  const [revenue, setRevenue] = useState<MonthlyRevenue[]>([]);
  const [testDrives, setTestDrives] = useState<SellerTestDrive[]>([]);
  const [stats, setStats] = useState<SellerStats | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    const auth = { token: sellerToken() };
    try {
      const [o, r, t] = await Promise.all([
        apiFetch<SellerOverview>("/selling/overview", auth),
        apiFetch<MonthlyRevenue[]>("/selling/revenue?months=6", auth),
        apiFetch<SellerTestDrive[]>("/selling/test-drives", auth),
      ]);
      setOverview(o);
      setRevenue(r);
      setTestDrives(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Loaded separately so a stats failure cannot tear down the rest of the page.
  const loadStats = useCallback(async () => {
    try {
      const s = await apiFetch<SellerStats>("/selling/stats?months=6", { token: sellerToken() });
      setStats(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const kpiCards: KpiCard[] = overview
    ? [
        { label: "GMV", value: vnd(overview.money.gmvVnd), icon: <RiseOutlined /> },
        { label: "Doanh thu netto", value: vnd(overview.money.netRevenueVnd), icon: <WalletOutlined /> },
        { label: "Hoa hồng nền tảng", value: vnd(overview.money.commissionVnd), icon: <PercentageOutlined /> },
        { label: "Số dư", value: vnd(overview.money.balanceVnd), icon: <AccountBookOutlined /> },
        { label: "Payout đang chờ", value: vnd(overview.money.pendingPayoutsVnd), icon: <HourglassOutlined /> },
      ]
    : [];

  const inventoryEntries: Array<[string, number]> = overview
    ? [
        ["IN_STOCK", overview.inventory.inStock],
        ["IN_TRANSIT", overview.inventory.inTransit],
        ["PREORDER", overview.inventory.preorder],
        ["RESERVED", overview.inventory.reserved],
        ["ALLOCATED", overview.inventory.allocated],
        ["SOLD", overview.inventory.sold],
      ]
    : [];
  const inventoryTotal = inventoryEntries.reduce((sum, [, value]) => sum + value, 0);

  const statsTotals = stats?.totals;
  const rawStatsSeries = stats?.series;
  const statsSeries = Array.isArray(rawStatsSeries) ? rawStatsSeries : [];
  const netRevenueBars = statsSeries.map((row) => ({
    label: monthLabel(row.month),
    value: Number(row.netRevenueVnd ?? 0),
  }));
  const rawTopModels = stats?.topModels;
  const topModels = Array.isArray(rawTopModels) ? rawTopModels.slice(0, 5) : [];
  const statsTiles: Array<[string, string]> = statsTotals
    ? [
        ["GMV", vnd(statsTotals.gmvVnd ?? "0")],
        ["Doanh thu netto", vnd(statsTotals.netRevenueVnd ?? "0")],
        ["Hoa hồng nền tảng", vnd(statsTotals.commissionVnd ?? "0")],
        ["Chiết khấu đã dùng", vnd(statsTotals.discountAbsorbedVnd ?? "0")],
        ["Payout đã nhận", vnd(statsTotals.payoutPaidVnd ?? "0")],
        ["Số dư", vnd(statsTotals.balanceVnd ?? "0")],
        ["AOV (giá trị đơn TB)", vnd(statsTotals.avgOrderValueVnd ?? "0")],
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 4 }}>
          Tổng quan
        </Typography.Title>
        <Typography.Text type="secondary">
          {overview ? (
            <>
              Đại lý:{" "}
              <Typography.Text strong style={{ color: "#003F87" }}>
                {overview.dealer.name}
              </Typography.Text>
            </>
          ) : (
            "Số liệu kinh doanh của đại lý, cập nhật theo thời gian thực."
          )}
        </Typography.Text>
      </div>

      {error && <Alert type="error" showIcon message={error} />}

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
            <Skeleton active title={{ width: 180 }} paragraph={{ rows: 2 }} />
          </Card>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={16}>
              <Card>
                <Skeleton active title={{ width: 160 }} paragraph={{ rows: 6 }} />
              </Card>
            </Col>
            <Col xs={24} lg={8}>
              <Card>
                <Skeleton active title={{ width: 140 }} paragraph={{ rows: 4 }} />
              </Card>
            </Col>
          </Row>
          <Card>
            <Skeleton active title={{ width: 150 }} paragraph={{ rows: 6 }} />
          </Card>
        </div>
      )}

      {overview && (
        <>
          <Row gutter={[16, 16]}>
            {kpiCards.map((card) => (
              <Col key={card.label} xs={24} sm={12} md={8}>
                <Card>
                  <Statistic title={card.label} value={card.value} prefix={card.icon} />
                </Card>
              </Col>
            ))}
          </Row>

          <Card
            title="Đơn hàng & kho xe"
            extra={<Typography.Text type="secondary">Phân bố trạng thái đơn hàng và tồn kho hiện tại</Typography.Text>}
          >
            {Object.keys(overview.orders.byStatus).length === 0 ? (
              <Typography.Text type="secondary">
                Chưa có đơn hàng nào — trạng thái sẽ xuất hiện khi có đơn hàng đầu tiên.
              </Typography.Text>
            ) : (
              <Space wrap size={[16, 12]}>
                {Object.entries(overview.orders.byStatus).map(([status, statusCount]) => (
                  <span key={status}>
                    {statusTag(status)}{" "}
                    <Typography.Text strong>{count(statusCount)}</Typography.Text>
                  </span>
                ))}
              </Space>
            )}
            <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
              Kho xe của đại lý: <Typography.Text strong>{count(inventoryTotal)}</Typography.Text> xe
              {inventoryEntries.map(([label, value]) => (
                <span key={label}>
                  {" "}
                  · {label}: <Typography.Text strong>{count(value)}</Typography.Text>
                </span>
              ))}
            </Typography.Paragraph>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={16}>
              <Card
                title="Đơn hàng gần đây"
                extra={<Typography.Text type="secondary">Các đơn hàng mới nhất của đại lý</Typography.Text>}
              >
                {overview.recentOrders.length === 0 ? (
                  <EmptyHint
                    title="Chưa có đơn hàng nào."
                    hint="Đơn hàng mới từ khách hàng sẽ xuất hiện tại đây."
                  />
                ) : (
                  <Table<SellerOverviewOrder>
                    rowKey="id"
                    columns={RECENT_ORDER_COLUMNS}
                    dataSource={overview.recentOrders}
                    pagination={{ pageSize: 8, hideOnSinglePage: true }}
                  />
                )}
              </Card>
            </Col>
            <Col xs={24} lg={8}>
              <Card
                title="Lái thử sắp tới"
                extra={<Typography.Text type="secondary">Lịch lái thử của khách hàng từ hôm nay trở đi</Typography.Text>}
              >
                <List
                  dataSource={testDrives}
                  locale={{
                    emptyText: (
                      <EmptyHint
                        title="Chưa có lịch lái thử nào sắp tới."
                        hint="Lịch hẹn lái thử mới của khách hàng sẽ xuất hiện tại đây."
                      />
                    ),
                  }}
                  renderItem={(drive) => (
                    <List.Item>
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          width: "100%",
                        }}
                      >
                        <Space>
                          <CalendarOutlined style={{ color: "#00B4D8" }} />
                          <Typography.Text strong>
                            {formatDate(drive.slot.date)} · {drive.slot.startTime}
                          </Typography.Text>
                        </Space>
                        <Typography.Text type="secondary">{drive.user.name}</Typography.Text>
                      </div>
                    </List.Item>
                  )}
                />
              </Card>
            </Col>
          </Row>

          <Card
            title="Doanh thu theo tháng"
            extra={<Typography.Text type="secondary">6 tháng gần nhất</Typography.Text>}
          >
            {revenue.length === 0 ? (
              <EmptyHint
                title="Chưa có dữ liệu doanh thu."
                hint="Doanh thu sẽ được ghi nhận sau khi bạn có đơn hàng đầu tiên."
              />
            ) : (
              <Table<MonthlyRevenue>
                rowKey="month"
                columns={REVENUE_COLUMNS}
                dataSource={revenue}
                pagination={false}
              />
            )}
          </Card>

          <Card
            title="Thống kê tài chính"
            extra={
              stats ? (
                <Space>
                  <DeltaPctChip deltaPct={stats.growth?.netRevenueMoMPct ?? null} />
                  <Typography.Text type="secondary">
                    Doanh thu netto so với tháng trước
                  </Typography.Text>
                </Space>
              ) : (
                <Typography.Text type="secondary">6 tháng gần nhất</Typography.Text>
              )
            }
          >
            {!stats ? (
              error ? (
                <Alert type="error" showIcon message="Không tải được thống kê tài chính." />
              ) : (
                <div aria-busy="true" aria-label="Đang tải thống kê tài chính">
                  <Skeleton active title={{ width: "30%" }} paragraph={{ rows: 7 }} />
                </div>
              )
            ) : (
              <>
                <Row gutter={[16, { xs: 16, sm: 24 }]}>
                  {statsTiles.map(([label, value]) => (
                    <Col key={label} xs={12} md={8} lg={6}>
                      <Statistic title={label} value={value} styles={{ content: { fontWeight: 600 } }} />
                    </Col>
                  ))}
                </Row>
                <Row gutter={[16, 16]} style={{ marginTop: 24 }}>
                  <Col xs={24} lg={12}>
                    <Typography.Text strong>Doanh thu netto theo tháng</Typography.Text>
                    <div style={{ marginTop: 8 }}>
                      <MiniBarChart data={netRevenueBars} />
                    </div>
                  </Col>
                  <Col xs={24} lg={12}>
                    <Typography.Text strong>Mẫu xe bán chạy</Typography.Text>
                    {topModels.length === 0 ? (
                      <EmptyHint
                        title="Chưa có dữ liệu mẫu xe."
                        hint="Mẫu xe bán chạy sẽ xuất hiện khi có đơn hàng hoàn tất."
                      />
                    ) : (
                      <List
                        dataSource={topModels}
                        renderItem={(model, index) => (
                          <List.Item>
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 8,
                                width: "100%",
                              }}
                            >
                              <Space>
                                <Avatar
                                  size={24}
                                  style={{ backgroundColor: "#f1f5f9", color: "#475569", fontSize: 12, fontWeight: 800 }}
                                >
                                  {index + 1}
                                </Avatar>
                                <Typography.Text strong>{model.modelName ?? "—"}</Typography.Text>
                              </Space>
                              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                                {count(Number(model.orders ?? 0))} đơn ·{" "}
                                <Typography.Text strong>{vnd(model.gmvVnd ?? "0")}</Typography.Text>
                              </Typography.Text>
                            </div>
                          </List.Item>
                        )}
                      />
                    )}
                  </Col>
                </Row>
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
