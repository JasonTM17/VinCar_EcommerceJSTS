"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Segmented, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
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

  return (
    <div className="space-y-6">
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Giới thiệu &amp; thưởng
      </Typography.Title>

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
            <KpiCard title="Tổng lượt giới thiệu" value={formatCount(summary.total)} sparkline="none" />
            <KpiCard
              title="Chờ đặt cọc"
              value={formatCount(summary.statuses.PENDING.count)}
              meta="Chưa đủ điều kiện"
              sparkline="none"
            />
            <KpiCard
              title="Đủ điều kiện chờ thưởng"
              value={formatCount(qualified.count)}
              meta={`Tổng 2 phía ${formatVnd(totalRewardTwice(qualified.rewardVnd))}`}
              sparkline="none"
            />
            <KpiCard
              title="Đã thưởng"
              value={formatCount(rewarded.count)}
              meta={`Đã ghi nhận ${formatVnd(totalRewardTwice(rewarded.rewardVnd))}`}
              sparkline="none"
            />
            <KpiCard
              title="Đã hủy"
              value={formatCount(summary.statuses.CANCELLED.count)}
              meta="Theo đơn hủy"
              sparkline="none"
            />
          </section>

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
