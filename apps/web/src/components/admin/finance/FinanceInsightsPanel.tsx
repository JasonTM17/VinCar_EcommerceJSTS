"use client";

import { useState } from "react";
import { Alert, Button, Card, Segmented, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import {
  batteryModeLabel,
  formatCount,
  formatVnd,
  ledgerTypeLabel,
  paymentProviderLabel,
  shortDateTimeVi,
  sumVndStrings,
  type FinanceBatteryModeRow,
  type FinanceCampaignRow,
  type FinanceCouponRow,
  type FinanceInsights,
  type FinanceLedgerRow,
  type FinanceOrderStatusRow,
  type FinancePaymentProviderRow,
  type FinancePaymentStatusRow,
  type FinanceReferralRow,
  type FinanceStatusMoneyRow,
  type FinanceVehicleModelRow,
  type FinanceVehicleTrimRow,
} from "@/lib/admin-finance-insights";

type DetailView = "commerce" | "cash" | "growth";

export type FinanceInsightsPanelProps = {
  insights: FinanceInsights | null;
  loading: boolean;
  error?: string;
  onRetry: () => void;
  csvPath: string;
};

function SectionTitle({ children }: { children: string }) {
  return (
    <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 10 }}>
      {children}
    </Typography.Title>
  );
}

function emptyLocale(title: string) {
  return { emptyText: <TableEmpty title={title} /> };
}

const compactPagination = { pageSize: 5, hideOnSinglePage: true };

export function FinanceInsightsPanel({ insights, loading, error = "", onRetry, csvPath }: FinanceInsightsPanelProps) {
  const [view, setView] = useState<DetailView>("commerce");

  const vehicleModelColumns: TableProps<FinanceVehicleModelRow>["columns"] = [
    { title: "Mẫu xe", dataIndex: "modelName", render: (value: string) => <span className="font-semibold">{value}</span> },
    { title: "Đơn", dataIndex: "orders", render: (value: number) => formatCount(value) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string) => formatVnd(value) },
    { title: "Thuần", dataIndex: "netRevenueVnd", render: (value: string) => formatVnd(value) },
    { title: "Hoa hồng", dataIndex: "commissionVnd", render: (value: string) => formatVnd(value) },
  ];

  const vehicleTrimColumns: TableProps<FinanceVehicleTrimRow>["columns"] = [
    {
      title: "Phiên bản",
      render: (_, row) => (
        <span>
          <span className="font-semibold">{row.trimName}</span>
          <span className="block text-xs opacity-70">{row.modelName}</span>
        </span>
      ),
    },
    { title: "Đơn", dataIndex: "orders", render: (value: number) => formatCount(value) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string) => formatVnd(value) },
    { title: "Thuần", dataIndex: "netRevenueVnd", render: (value: string) => formatVnd(value) },
  ];

  const orderStatusColumns: TableProps<FinanceOrderStatusRow>["columns"] = [
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Đơn", dataIndex: "orders", render: (value: number) => formatCount(value) },
    { title: "Giá trị", dataIndex: "amountVnd", render: (value: string) => formatVnd(value) },
  ];

  const batteryColumns: TableProps<FinanceBatteryModeRow>["columns"] = [
    { title: "Hình thức pin", dataIndex: "mode", render: (value: string) => batteryModeLabel(value) },
    { title: "Đơn", dataIndex: "orders", render: (value: number) => formatCount(value) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string) => formatVnd(value) },
    { title: "Thuần", dataIndex: "netRevenueVnd", render: (value: string) => formatVnd(value) },
  ];

  const tradeInColumns: TableProps<FinanceStatusMoneyRow>["columns"] = [
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Yêu cầu", dataIndex: "count", render: (value: number) => formatCount(value) },
    { title: "Tổng offer", dataIndex: "amountVnd", render: (value: string) => formatVnd(value) },
  ];

  const paymentProviderColumns: TableProps<FinancePaymentProviderRow>["columns"] = [
    { title: "Kênh thanh toán", dataIndex: "provider", render: (value: string) => <span className="font-semibold">{paymentProviderLabel(value)}</span> },
    { title: "Lượt", dataIndex: "payments", render: (value: number) => formatCount(value) },
    { title: "Tổng ghi nhận", dataIndex: "amountVnd", render: (value: string) => formatVnd(value) },
    { title: "Thành công", dataIndex: "succeededVnd", render: (value: string) => formatVnd(value) },
    { title: "Đã hoàn", dataIndex: "refundedVnd", render: (value: string) => formatVnd(value) },
  ];

  const paymentStatusColumns: TableProps<FinancePaymentStatusRow>["columns"] = [
    { title: "Kênh", dataIndex: "provider", render: (value: string) => paymentProviderLabel(value) },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Lượt", dataIndex: "payments", render: (value: number) => formatCount(value) },
    { title: "Giá trị", dataIndex: "amountVnd", render: (value: string) => formatVnd(value) },
  ];

  const statusMoneyColumns: TableProps<FinanceStatusMoneyRow>["columns"] = [
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Số lượng", dataIndex: "count", render: (value: number) => formatCount(value) },
    { title: "Giá trị", dataIndex: "amountVnd", render: (value: string) => formatVnd(value) },
  ];

  const ledgerColumns: TableProps<FinanceLedgerRow>["columns"] = [
    { title: "Loại bút toán", dataIndex: "type", render: (value: string) => ledgerTypeLabel(value) },
    { title: "Hướng", dataIndex: "direction", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Số bút toán", dataIndex: "count", render: (value: number) => formatCount(value) },
    { title: "Giá trị", dataIndex: "amountVnd", render: (value: string) => formatVnd(value) },
  ];

  const couponColumns: TableProps<FinanceCouponRow>["columns"] = [
    {
      title: "Mã giảm giá",
      render: (_, row) => (
        <span>
          <span className="font-semibold">{row.code}</span>
          <span className="block text-xs opacity-70">{row.name}</span>
        </span>
      ),
    },
    { title: "Lượt dùng", dataIndex: "redemptions", render: (value: number) => formatCount(value) },
    { title: "Giảm giá", dataIndex: "discountVnd", render: (value: string) => formatVnd(value) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string) => formatVnd(value) },
    { title: "Thuần", dataIndex: "netRevenueVnd", render: (value: string) => formatVnd(value) },
  ];

  const campaignColumns: TableProps<FinanceCampaignRow>["columns"] = [
    {
      title: "Chiến dịch",
      render: (_, row) => (
        <span>
          <span className="font-semibold">{row.campaignName || row.campaignCode}</span>
          <span className="block text-xs opacity-70">
            {row.campaignCode}
            {row.channel ? ` · ${row.channel}` : ""}
          </span>
        </span>
      ),
    },
    { title: "Đơn", dataIndex: "orders", render: (value: number) => formatCount(value) },
    { title: "Giá trị giao dịch", dataIndex: "gmvVnd", render: (value: string) => formatVnd(value) },
    { title: "Thuần", dataIndex: "netRevenueVnd", render: (value: string) => formatVnd(value) },
    { title: "Hoa hồng", dataIndex: "commissionVnd", render: (value: string) => formatVnd(value) },
  ];

  const referralColumns: TableProps<FinanceReferralRow>["columns"] = [
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusDotChip status={value} /> },
    { title: "Số lượng", dataIndex: "count", render: (value: number) => formatCount(value) },
    { title: "Thưởng cam kết", dataIndex: "rewardVnd", render: (value: string) => formatVnd(value) },
  ];

  const renderCommerce = (data: FinanceInsights) => (
    <div className="space-y-6">
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          <SectionTitle>Doanh thu theo mẫu xe</SectionTitle>
          <Table<FinanceVehicleModelRow>
            size="middle"
            rowKey="modelName"
            pagination={compactPagination}
            scroll={{ x: 760 }}
            locale={emptyLocale("Chưa có doanh thu theo mẫu xe")}
            columns={vehicleModelColumns}
            dataSource={data.vehicleModels}
          />
        </div>
        <div>
          <SectionTitle>Phiên bản bán chạy</SectionTitle>
          <Table<FinanceVehicleTrimRow>
            size="middle"
            rowKey={(row) => `${row.modelName}:${row.trimName}`}
            pagination={compactPagination}
            scroll={{ x: 680 }}
            locale={emptyLocale("Chưa có doanh thu theo phiên bản")}
            columns={vehicleTrimColumns}
            dataSource={data.vehicleTrims}
          />
        </div>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          <SectionTitle>Trạng thái đơn hàng</SectionTitle>
          <Table<FinanceOrderStatusRow>
            size="middle"
            rowKey="status"
            pagination={compactPagination}
            scroll={{ x: 520 }}
            locale={emptyLocale("Chưa có đơn hàng trong kỳ")}
            columns={orderStatusColumns}
            dataSource={data.ordersByStatus}
          />
        </div>
        <div>
          <SectionTitle>Hình thức pin</SectionTitle>
          <Table<FinanceBatteryModeRow>
            size="middle"
            rowKey="mode"
            pagination={compactPagination}
            scroll={{ x: 620 }}
            locale={emptyLocale("Chưa có dữ liệu hình thức pin")}
            columns={batteryColumns}
            dataSource={data.batteryModes}
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard title="Tín dụng trade-in đã áp dụng" value={formatVnd(data.tradeIn.creditVnd)} />
        <KpiCard title="Đơn dùng trade-in" value={formatCount(data.tradeIn.creditedOrders)} />
      </div>
      <div>
        <SectionTitle>Yêu cầu trade-in</SectionTitle>
        <Table<FinanceStatusMoneyRow>
          size="middle"
          rowKey="status"
          pagination={compactPagination}
          scroll={{ x: 620 }}
          locale={emptyLocale("Chưa có yêu cầu trade-in")}
          columns={tradeInColumns}
          dataSource={data.tradeIn.requestsByStatus}
        />
      </div>
    </div>
  );

  const renderCash = (data: FinanceInsights) => {
    const paymentsTotalVnd = sumVndStrings(data.paymentProviders.map((row) => row.amountVnd));
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard title="Tổng tiền thanh toán" value={formatVnd(paymentsTotalVnd)} />
          <KpiCard
            title="Hoàn tiền chờ duyệt"
            value={formatVnd(data.refundQueue.requestedVnd)}
            meta={`${formatCount(data.refundQueue.requestedCount)} yêu cầu`}
            deltaHint={`Cũ nhất: ${shortDateTimeVi(data.refundQueue.oldestRequestedAt)}`}
          />
          <KpiCard
            title="Payout chờ duyệt"
            value={formatVnd(data.payoutQueue.pendingVnd)}
            meta={`${formatCount(data.payoutQueue.pendingCount)} đợt`}
            deltaHint={`Cũ nhất: ${shortDateTimeVi(data.payoutQueue.oldestPendingAt)}`}
          />
          <KpiCard
            title="Payout đã duyệt chờ chi"
            value={formatVnd(data.payoutQueue.approvedVnd)}
            meta={`${formatCount(data.payoutQueue.approvedCount)} đợt`}
            deltaHint={`Cũ nhất: ${shortDateTimeVi(data.payoutQueue.oldestApprovedAt)}`}
          />
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div>
            <SectionTitle>Kênh thanh toán</SectionTitle>
            <Table<FinancePaymentProviderRow>
              size="middle"
              rowKey="provider"
              pagination={compactPagination}
              scroll={{ x: 760 }}
              locale={emptyLocale("Chưa có giao dịch thanh toán")}
              columns={paymentProviderColumns}
              dataSource={data.paymentProviders}
            />
          </div>
          <div>
            <SectionTitle>Trạng thái thanh toán chi tiết</SectionTitle>
            <Table<FinancePaymentStatusRow>
              size="middle"
              rowKey={(row) => `${row.provider}:${row.status}`}
              pagination={compactPagination}
              scroll={{ x: 680 }}
              locale={emptyLocale("Chưa có trạng thái thanh toán")}
              columns={paymentStatusColumns}
              dataSource={data.paymentStatuses}
            />
          </div>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <div>
            <SectionTitle>Hoàn tiền theo trạng thái</SectionTitle>
            <Table<FinanceStatusMoneyRow>
              size="middle"
              rowKey="status"
              pagination={compactPagination}
              scroll={{ x: 560 }}
              locale={emptyLocale("Chưa có hoàn tiền trong kỳ")}
              columns={statusMoneyColumns}
              dataSource={data.refundsByStatus}
            />
          </div>
          <div>
            <SectionTitle>Payout theo trạng thái</SectionTitle>
            <Table<FinanceStatusMoneyRow>
              size="middle"
              rowKey="status"
              pagination={compactPagination}
              scroll={{ x: 560 }}
              locale={emptyLocale("Chưa có payout trong kỳ")}
              columns={statusMoneyColumns}
              dataSource={data.payoutsByStatus}
            />
          </div>
        </div>
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle>Sổ cái theo loại bút toán</SectionTitle>
            <Typography.Text type="secondary">Ròng trong kỳ: {formatVnd(data.ledgerNetVnd)}</Typography.Text>
          </div>
          <Table<FinanceLedgerRow>
            size="middle"
            rowKey={(row) => `${row.type}:${row.direction}`}
            pagination={compactPagination}
            scroll={{ x: 720 }}
            locale={emptyLocale("Chưa có bút toán trong kỳ")}
            columns={ledgerColumns}
            dataSource={data.ledgerEntries}
          />
        </div>
      </div>
    );
  };

  const renderGrowth = (data: FinanceInsights) => (
    <div className="space-y-6">
      <div>
        <SectionTitle>Hiệu quả mã giảm giá</SectionTitle>
        <Table<FinanceCouponRow>
          size="middle"
          rowKey="couponId"
          pagination={compactPagination}
          scroll={{ x: 820 }}
          locale={emptyLocale("Chưa có lượt dùng mã giảm giá")}
          columns={couponColumns}
          dataSource={data.coupons}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          <SectionTitle>Doanh thu theo chiến dịch</SectionTitle>
          <Table<FinanceCampaignRow>
            size="middle"
            rowKey="campaignCode"
            pagination={compactPagination}
            scroll={{ x: 700 }}
            locale={emptyLocale("Chưa có đơn gắn chiến dịch")}
            columns={campaignColumns}
            dataSource={data.campaigns}
          />
        </div>
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle>Giới thiệu bạn bè</SectionTitle>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Thưởng cam kết, chưa phát sinh chi
            </Typography.Text>
          </div>
          <Table<FinanceReferralRow>
            size="middle"
            rowKey="status"
            pagination={compactPagination}
            scroll={{ x: 560 }}
            locale={emptyLocale("Chưa có referral trong kỳ")}
            columns={referralColumns}
            dataSource={data.referrals}
          />
        </div>
      </div>
    </div>
  );

  return (
    <Card
      title="Phân tích chi tiết"
      extra={
        <Space wrap>
          <Segmented
            aria-label="Nhóm phân tích chi tiết"
            value={view}
            onChange={(value) => setView(value as DetailView)}
            options={[
              { label: "Xe & đơn hàng", value: "commerce" },
              { label: "Dòng tiền", value: "cash" },
              { label: "Ưu đãi & chiến dịch", value: "growth" },
            ]}
          />
          <CsvDownloadButton path={csvPath} label="CSV chi tiết" />
        </Space>
      }
    >
      {loading ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <Card key={index} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </div>
      ) : error ? (
        <Alert
          type="error"
          showIcon
          title="Không tải được phân tích chi tiết."
          description={error}
          action={
            <Button size="small" onClick={onRetry}>
              Thử lại
            </Button>
          }
        />
      ) : insights ? (
        view === "commerce" ? renderCommerce(insights) : view === "cash" ? renderCash(insights) : renderGrowth(insights)
      ) : (
        <TableEmpty title="Chưa có dữ liệu phân tích" />
      )}
    </Card>
  );
}
