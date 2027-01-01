"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Segmented, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { DonutChart, GroupedBarChart, KpiCard, RankingBar } from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  formatPercentVi,
  safePercent,
  toChartNumber,
} from "@/components/admin/AdminStatChartCore";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatCount, formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";

type ReferralStatus = "PENDING" | "QUALIFIED" | "REWARDED" | "CANCELLED";
type Party = { id: string; name: string; email: string };
type ReferralRow = {
  id: string;
  code: string;
  status: ReferralStatus;
  rewardType: string;
  rewardVnd: string;
  rewardTotalVnd: string;
  orderId: string | null;
  createdAt: string;
  qualifiedAt: string | null;
  rewardedAt: string | null;
  cancelledAt: string | null;
  referrer: Party | null;
  referee: Party | null;
  order: { id: string; status: string; amountVnd: string; dealerId: string; createdAt: string } | null;
};
type ReferralListResponse = {
  data: ReferralRow[];
  summary: { total: number; statuses: Record<ReferralStatus, { count: number; rewardVnd: string }> };
  meta: { page: number; limit: number; total: number; pages: number };
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);
const PAGE_SIZE = 10;

const STATUS_LABEL: Record<ReferralStatus, string> = {
  PENDING: "Chờ cọc",
  QUALIFIED: "Đủ điều kiện",
  REWARDED: "Đã thưởng",
  CANCELLED: "Đã hủy",
};

function statusTone(status: ReferralStatus): string {
  if (status === "PENDING") return "PENDING";
  if (status === "QUALIFIED") return "APPROVED";
  if (status === "REWARDED") return "COMPLETED";
  return "CANCELLED";
}

function totalRewardTwice(value: string): string {
  try {
    return (BigInt(value) * 2n).toString();
  } catch {
    return "0";
  }
}

export default function AdminReferralsPage() {
  const { message } = App.useApp();
  const [data, setData] = useState<ReferralListResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | ReferralStatus>("ALL");
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [rewardRow, setRewardRow] = useState<ReferralRow | null>(null);
  const [rewardRef, setRewardRef] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      const result = await apiFetch<ReferralListResponse>(`/admin/referrals?${params.toString()}`, { token: token() });
      setData(result);
    } catch (e) {
      setData(null);
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmRewarded(row: ReferralRow, fulfilmentRef: string) {
    setBusyId(row.id);
    setError("");
    try {
      await apiFetch(`/admin/referrals/${row.id}/reward`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ fulfilmentRef: fulfilmentRef.trim() }),
      });
      void message.success(`Đã xác nhận thưởng cho mã ${row.code}.`);
      setRewardRow(null);
      setRewardRef("");
      await load();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setError(msg);
      void message.error(msg);
    } finally {
      setBusyId("");
    }
  }

  const columns: TableProps<ReferralRow>["columns"] = [
    { title: "Mã", dataIndex: "code", render: (value: string) => <span className="font-mono text-xs">{value}</span> },
    {
      title: "Người giới thiệu",
      dataIndex: "referrer",
      render: (party: Party | null) =>
        party ? (
          <div className="min-w-[180px]">
            <div className="font-semibold">{party.name}</div>
            <div className="text-xs opacity-70">{party.email}</div>
          </div>
        ) : (
          "—"
        ),
    },
    {
      title: "Người được giới thiệu",
      dataIndex: "referee",
      render: (party: Party | null) =>
        party ? (
          <div className="min-w-[180px]">
            <div className="font-semibold">{party.name}</div>
            <div className="text-xs opacity-70">{party.email}</div>
          </div>
        ) : (
          "—"
        ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: ReferralStatus) => <StatusDotChip status={statusTone(value)} label={STATUS_LABEL[value] ?? value} />,
    },
    {
      title: "Thưởng mỗi bên",
      dataIndex: "rewardVnd",
      align: "right",
      render: (value: string, row) => (
        <div>
          <div className="tabular-nums font-semibold">{formatVnd(value)}</div>
          <div className="text-xs opacity-70">Tổng 2 phía {formatVnd(row.rewardTotalVnd)}</div>
        </div>
      ),
    },
    {
      title: "Đơn hàng",
      dataIndex: "order",
      render: (order: ReferralRow["order"]) =>
        order ? (
          <div className="min-w-[140px]">
            <div className="font-mono text-xs">{order.id.slice(0, 12)}…</div>
            <div className="mt-1 flex items-center gap-1.5">
              <StatusDotChip status={order.status} />
              <span className="text-xs tabular-nums">{formatVnd(order.amountVnd)}</span>
            </div>
          </div>
        ) : (
          "—"
        ),
    },
    {
      title: "Mốc thời gian",
      render: (_, row) => (
        <div className="min-w-[180px] text-xs leading-5">
          <div>Tạo: {shortDateTimeVi(row.createdAt)}</div>
          {row.qualifiedAt && <div>Đủ ĐK: {shortDateTimeVi(row.qualifiedAt)}</div>}
          {row.rewardedAt && <div>Đã thưởng: {shortDateTimeVi(row.rewardedAt)}</div>}
          {row.cancelledAt && <div>Đã hủy: {shortDateTimeVi(row.cancelledAt)}</div>}
        </div>
      ),
    },
    {
      title: "Thao tác",
      width: 190,
      render: (_, row) =>
        row.status === "QUALIFIED" ? (
          <Button
            size="small"
            type="primary"
            loading={busyId === row.id}
            disabled={!!busyId && busyId !== row.id}
            onClick={() => {
              setRewardRow(row);
              setRewardRef("");
            }}
          >
            Xác nhận đã thưởng
          </Button>
        ) : (
          "—"
        ),
    },
  ];

  const summary = data?.summary;
  const qualified = summary?.statuses.QUALIFIED ?? { count: 0, rewardVnd: "0" };
  const rewarded = summary?.statuses.REWARDED ?? { count: 0, rewardVnd: "0" };
  const pending = summary?.statuses.PENDING ?? { count: 0, rewardVnd: "0" };
  const cancelled = summary?.statuses.CANCELLED ?? { count: 0, rewardVnd: "0" };
  const totalReferrals = Number(summary?.total ?? 0);
  const pendingCount = Number(pending.count ?? 0);
  const qualifiedCount = Number(qualified.count ?? 0);
  const rewardedCount = Number(rewarded.count ?? 0);
  const cancelledCount = Number(cancelled.count ?? 0);
  const eligibleCount = qualifiedCount + rewardedCount;
  const qualifiedRate = safePercent(eligibleCount, totalReferrals, 1);
  const rewardRate = safePercent(rewardedCount, eligibleCount, 1);
  const cancelRate = safePercent(cancelledCount, totalReferrals, 1);
  const pendingRewardTotalVnd = totalRewardTwice(qualified.rewardVnd);
  const rewardedTotalVnd = totalRewardTwice(rewarded.rewardVnd);
  const pendingSideRewardVnd = totalRewardTwice(pending.rewardVnd);
  const cancelledSideRewardVnd = totalRewardTwice(cancelled.rewardVnd);
  const statusDonut = [
    {
      label: STATUS_LABEL.PENDING,
      value: pendingCount,
      formatted: `${formatCount(pendingCount)} lượt`,
      color: CHART_COLORS.amber,
    },
    {
      label: STATUS_LABEL.QUALIFIED,
      value: qualifiedCount,
      formatted: `${formatCount(qualifiedCount)} lượt`,
      color: CHART_COLORS.blue,
    },
    {
      label: STATUS_LABEL.REWARDED,
      value: rewardedCount,
      formatted: `${formatCount(rewardedCount)} lượt`,
      color: CHART_COLORS.green,
    },
    {
      label: STATUS_LABEL.CANCELLED,
      value: cancelledCount,
      formatted: `${formatCount(cancelledCount)} lượt`,
      color: CHART_COLORS.rose,
    },
  ];
  const funnelBuckets = [STATUS_LABEL.PENDING, STATUS_LABEL.QUALIFIED, STATUS_LABEL.REWARDED, STATUS_LABEL.CANCELLED];
  const funnelSeries = [
    {
      label: "Lượt giới thiệu",
      color: CHART_COLORS.blue,
      values: [pendingCount, qualifiedCount, rewardedCount, cancelledCount],
    },
  ];
  const rateRanking = [
    { key: "qualified", label: "Đủ điều kiện / tổng", value: qualifiedRate, color: CHART_COLORS.blue },
    { key: "reward", label: "Đã thưởng / đủ điều kiện", value: rewardRate, color: CHART_COLORS.green },
    { key: "cancel", label: "Đã hủy / tổng", value: cancelRate, color: CHART_COLORS.rose },
  ]
    .filter((item) => item.value !== null)
    .map((item) => ({
      label: item.label,
      value: Number(item.value ?? 0),
      formatted: formatPercentVi(item.value),
      color: item.color,
    }));
  const rewardRanking = [
    {
      label: `${STATUS_LABEL.REWARDED} (2 phía)`,
      value: toChartNumber(rewardedTotalVnd),
      formatted: formatVnd(rewardedTotalVnd),
      color: CHART_COLORS.green,
    },
    {
      label: `${STATUS_LABEL.QUALIFIED} (2 phía)`,
      value: toChartNumber(pendingRewardTotalVnd),
      formatted: formatVnd(pendingRewardTotalVnd),
      color: CHART_COLORS.blue,
    },
    {
      label: `${STATUS_LABEL.PENDING} (2 phía)`,
      value: toChartNumber(pendingSideRewardVnd),
      formatted: formatVnd(pendingSideRewardVnd),
      color: CHART_COLORS.amber,
    },
    {
      label: `${STATUS_LABEL.CANCELLED} (2 phía)`,
      value: toChartNumber(cancelledSideRewardVnd),
      formatted: formatVnd(cancelledSideRewardVnd),
      color: CHART_COLORS.rose,
    },
  ];
  const statusFilterLabel = statusFilter === "ALL" ? "Tất cả trạng thái" : STATUS_LABEL[statusFilter];
  const aiContext = `Bộ lọc: ${statusFilterLabel}${summary ? ` · ${formatCount(summary.total)} lượt giới thiệu` : ""}`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc/trang hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Tỷ lệ giới thiệu đủ điều kiện đang ở mức nào?",
    "Vì sao lượt giới thiệu bị hủy hoặc chờ cọc?",
    "Quy trình chi thưởng còn tồn đọng bao nhiêu?",
    "Người giới thiệu nào nên được khích lệ để tăng lượt giới thiệu?",
    "Chi phí thưởng giới thiệu so với giá trị đơn hàng ra sao?",
    "Làm sao tăng tỷ lệ chuyển đổi từ giới thiệu?",
  ];

  return (
    <div className="space-y-6">
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Giới thiệu &amp; thưởng
      </Typography.Title>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Giới thiệu & thưởng"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về phễu giới thiệu, tỷ lệ thưởng hoặc tăng trưởng giới thiệu…"
      />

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

      {!loaded ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }, (_, i) => (
              <Card key={i} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </div>
      ) : data && summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard title="Tổng lượt giới thiệu" value={formatCount(summary.total)} />
            <KpiCard
              title="Chờ đặt cọc"
              value={formatCount(summary.statuses.PENDING.count)}
              meta="Chưa đủ điều kiện"
            />
            <KpiCard
              title="Đủ điều kiện chờ thưởng"
              value={formatCount(qualified.count)}
              meta={`Tổng 2 phía ${formatVnd(totalRewardTwice(qualified.rewardVnd))}`}
            />
            <KpiCard
              title="Đã thưởng"
              value={formatCount(rewarded.count)}
              meta={`Đã ghi nhận ${formatVnd(totalRewardTwice(rewarded.rewardVnd))}`}
            />
            <KpiCard
              title="Đã hủy"
              value={formatCount(summary.statuses.CANCELLED.count)}
              meta="Theo đơn hủy"
            />
          </section>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tỷ lệ chuyển đổi và giá trị thưởng giới thiệu">
            <KpiCard
              title="Tỷ lệ đủ điều kiện"
              value={qualifiedRate === null ? "—" : formatPercentVi(qualifiedRate, 1)}
              meta={`${formatCount(eligibleCount)} / ${formatCount(totalReferrals)} lượt`}
            />
            <KpiCard
              title="Tỷ lệ đã thưởng"
              value={rewardRate === null ? "—" : formatPercentVi(rewardRate, 1)}
              meta={`${formatCount(rewardedCount)} / ${formatCount(eligibleCount)} lượt đủ ĐK`}
            />
            <KpiCard
              title="Thưởng chờ chi trả (2 phía)"
              value={formatVnd(pendingRewardTotalVnd)}
              meta={`${formatCount(qualifiedCount)} lượt đủ điều kiện`}
            />
            <KpiCard
              title="Đã chi thưởng (2 phía)"
              value={formatVnd(rewardedTotalVnd)}
              meta={`${formatCount(rewardedCount)} lượt đã thưởng`}
            />
          </section>

          <Card title="Phân tích phễu & thưởng giới thiệu" size="small">
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Cơ cấu trạng thái giới thiệu</h3>
                <DonutChart
                  title="Cơ cấu trạng thái giới thiệu"
                  data={statusDonut}
                  centerLabel="Lượt giới thiệu"
                  totalFormatted={formatCount(totalReferrals)}
                  formatValue={(value) => `${formatCount(value)} lượt`}
                  emptyTitle="Chưa có lượt giới thiệu"
                  emptyHint="Lượt giới thiệu phát sinh khi khách nhập mã ở bước thanh toán sẽ xuất hiện tại đây."
                />
              </div>
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Tỷ lệ chuyển đổi &amp; chi thưởng</h3>
                <RankingBar
                  title="Tỷ lệ chuyển đổi & chi thưởng giới thiệu"
                  items={rateRanking}
                  formatValue={(value) => formatPercentVi(value, 1)}
                  emptyTitle="Chưa đủ dữ liệu tỷ lệ"
                  emptyHint="Cần ít nhất một lượt giới thiệu để tính tỷ lệ chuyển đổi."
                />
                <div className="mt-4">
                  <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Giá trị thưởng theo trạng thái (2 phía)</h3>
                  <RankingBar
                    title="Giá trị thưởng theo trạng thái"
                    items={rewardRanking}
                    formatValue={(value) => formatVnd(Math.round(value))}
                    emptyTitle="Chưa có giá trị thưởng"
                    emptyHint="Giá trị thưởng sẽ xuất hiện khi có lượt giới thiệu đủ điều kiện."
                  />
                </div>
              </div>
            </div>
            <div className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Phễu trạng thái giới thiệu</h3>
              <GroupedBarChart
                title="Phễu trạng thái giới thiệu"
                buckets={funnelBuckets}
                series={funnelSeries}
                formatValue={(value) => formatCount(value)}
                emptyTitle="Chưa có dữ liệu phễu giới thiệu"
                emptyHint="Phễu sẽ hiển thị khi có lượt giới thiệu theo từng trạng thái."
              />
            </div>
          </Card>

          <Card
            title="Danh sách lượt giới thiệu"
            extra={
              <Space wrap>
                <Segmented
                  aria-label="Lọc trạng thái giới thiệu"
                  value={statusFilter}
                  onChange={(value) => {
                    setStatusFilter(value as "ALL" | ReferralStatus);
                    setPage(1);
                  }}
                  options={[
                    { label: "Tất cả", value: "ALL" },
                    { label: "Chờ cọc", value: "PENDING" },
                    { label: "Đủ điều kiện", value: "QUALIFIED" },
                    { label: "Đã thưởng", value: "REWARDED" },
                    { label: "Đã hủy", value: "CANCELLED" },
                  ]}
                />
              </Space>
            }
          >
            <Typography.Paragraph type="secondary" style={{ marginTop: 0, fontSize: 12 }}>
              Chương trình ghi nhận thưởng thủ công sau khi đơn của người được giới thiệu đã đặt cọc; xác nhận ở đây sẽ
              khóa trạng thái Đã thưởng, ghi audit và gửi thông báo cho cả hai bên.
            </Typography.Paragraph>
            <Table<ReferralRow>
              size="middle"
              rowKey="id"
              loading={!loaded}
              pagination={{
                current: data.meta.page,
                pageSize: data.meta.limit,
                total: data.meta.total,
                showSizeChanger: false,
                hideOnSinglePage: true,
                onChange: (nextPage) => setPage(nextPage),
              }}
              scroll={{ x: 1220 }}
              columns={columns}
              dataSource={data.data}
              locale={{
                emptyText: (
                  <TableEmpty
                    title={statusFilter === "ALL" ? "Chưa có lượt giới thiệu" : "Không có bản ghi phù hợp"}
                    hint={
                      statusFilter === "ALL"
                        ? "Lượt giới thiệu phát sinh khi khách nhập mã ở bước thanh toán sẽ xuất hiện tại đây."
                        : "Đổi bộ lọc trạng thái để xem các lượt khác."
                    }
                  />
                ),
              }}
            />
          </Card>
        </>
      ) : (
        <Card>
          <TableEmpty title="Không tải được dữ liệu giới thiệu" hint="Nhấn “Thử lại” ở thông báo lỗi phía trên." />
        </Card>
      )}

      <Modal
        open={!!rewardRow}
        title={rewardRow ? `Xác nhận đã thưởng mã ${rewardRow.code}` : "Xác nhận đã thưởng"}
        okText="Xác nhận"
        cancelText="Hủy"
        confirmLoading={!!busyId}
        okButtonProps={{ disabled: rewardRef.trim().length < 3 }}
        onOk={() => rewardRow && void confirmRewarded(rewardRow, rewardRef)}
        onCancel={() => {
          setRewardRow(null);
          setRewardRef("");
        }}
      >
        {rewardRow ? (
          <>
            <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
              Ghi nhận {formatVnd(rewardRow.rewardVnd)} mỗi bên (tổng 2 phía {formatVnd(rewardRow.rewardTotalVnd)}).
            </Typography.Paragraph>
            <Form layout="vertical">
              <Form.Item label="Mã chứng từ chi thưởng" style={{ marginBottom: 0 }}>
                <Input
                  aria-label="Mã chứng từ chi thưởng"
                  value={rewardRef}
                  maxLength={120}
                  placeholder="Vd: TXN-2026-0001"
                  onChange={(event) => setRewardRef(event.target.value)}
                />
              </Form.Item>
            </Form>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
