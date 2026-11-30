"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Card, Col, Empty, Row, Skeleton, Statistic, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import {
  type SellerPayout,
  formatDate,
  formatDateTime,
  sellerToken,
  shortId,
  statusTag,
  vnd,
} from "@/app/seller/_shared";

const PAYOUT_COLUMNS: TableColumnsType<SellerPayout> = [
  {
    title: "Mã payout",
    dataIndex: "id",
    key: "id",
    render: (id: string) => <Typography.Text code>{shortId(id)}</Typography.Text>,
  },
  {
    title: "Kỳ thanh toán",
    key: "period",
    render: (_value: unknown, payout: SellerPayout) =>
      `${formatDate(payout.periodStart)} → ${formatDate(payout.periodEnd)}`,
  },
  {
    title: "Số tiền",
    dataIndex: "amountVnd",
    key: "amountVnd",
    align: "right",
    render: (value: string) => <Typography.Text strong>{vnd(value)}</Typography.Text>,
  },
  {
    title: "Trạng thái",
    dataIndex: "status",
    key: "status",
    render: (status: string) => statusTag(status),
  },
  {
    title: "Ghi chú",
    dataIndex: "note",
    key: "note",
    ellipsis: true,
    render: (note?: string | null) => note ?? "—",
  },
  {
    title: "Ngày tạo",
    dataIndex: "createdAt",
    key: "createdAt",
    render: (value: string) => formatDateTime(value),
  },
];

export default function SellerPayoutsPage() {
  return (
    <SellerGuard>
      <SellerPayoutsContent />
    </SellerGuard>
  );
}

function SellerPayoutsContent() {
  const [payouts, setPayouts] = useState<SellerPayout[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerPayout[]>("/selling/payouts", {
        token: sellerToken(),
      });
      setPayouts(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Total received so far = sum of the PAID payouts (money strings from the API).
  const paidPayouts = payouts.filter((payout) => payout.status === "PAID");
  const totalPaidVnd = paidPayouts.reduce((sum, payout) => {
    const amount = Number(payout.amountVnd ?? 0);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);

  return (
    <div className="space-y-6">
      <div>
        <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 4 }}>
          Thanh toán
        </Typography.Title>
        <Typography.Text type="secondary">
          Lịch sử các đợt thanh toán (payout) từ nền tảng.
        </Typography.Text>
      </div>

      {error && <Alert type="error" showIcon message={error} />}

      {!loading && payouts.length > 0 && (
        <Card size="small">
          <Row gutter={[16, 16]} align="middle">
            <Col xs={24} sm={12}>
              <Statistic title="Tổng đã thanh toán" value={vnd(String(totalPaidVnd))} />
            </Col>
            <Col xs={24} sm={12}>
              <Statistic
                title="Đợt PAID"
                value={`${paidPayouts.length}/${payouts.length}`}
                styles={{ content: { color: "#003F87" } }}
              />
            </Col>
          </Row>
        </Card>
      )}

      <Card>
        <Table<SellerPayout>
          rowKey="id"
          columns={PAYOUT_COLUMNS}
          dataSource={loading ? [] : payouts}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải lịch sử thanh toán">
                <Skeleton active title={false} paragraph={{ rows: 5 }} />
              </div>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  <>
                    <div style={{ fontWeight: 600 }}>Chưa có đợt thanh toán nào.</div>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Các đợt thanh toán từ nền tảng sẽ xuất hiện tại đây khi được tạo.
                    </Typography.Text>
                  </>
                }
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}
