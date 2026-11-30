"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Empty, Row, Skeleton, Statistic, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import {
  DealerScopeBar,
  type SellerPayout,
  buildSellingPath,
  downloadCsvFile,
  formatDate,
  formatDateTime,
  sellerToken,
  shortId,
  statusTag,
  useSellerDealerScope,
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
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [payouts, setPayouts] = useState<SellerPayout[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerPayout[]>(
        buildSellingPath("/selling/payouts", scopeDealerId),
        { token: sellerToken() },
      );
      setPayouts(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const paidPayouts = payouts.filter((p) => p.status === "PAID");
  const pendingPayouts = payouts.filter((p) => p.status === "PENDING" || p.status === "APPROVED");
  const sumAmount = (rows: SellerPayout[]) =>
    rows.reduce((sum, p) => {
      const a = Number(p.amountVnd ?? 0);
      return sum + (Number.isFinite(a) ? a : 0);
    }, 0);

  const totalPaidVnd = sumAmount(paidPayouts);
  const totalPendingVnd = sumAmount(pendingPayouts);

  const exportCsv = () => {
    downloadCsvFile(
      `lacviet-payouts-${scopeDealerId ?? "seller"}.csv`,
      ["Ma_Payout", "Ky_Bat_Dau", "Ky_Ket_Thuc", "So_Tien_VND", "Trang_Thai", "Ghi_Chu", "Ngay_Tao"],
      payouts.map((p) => [p.id, p.periodStart, p.periodEnd, p.amountVnd, p.status, p.note ?? "", p.createdAt]),
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 4 }}>
            Thanh toán &amp; Đối soát hoa hồng
          </Typography.Title>
          <Typography.Text type="secondary">
            Lịch sử các đợt thanh toán (payout) từ nền tảng Lạc Việt EV.
          </Typography.Text>
        </div>
        <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={payouts.length === 0}>
          Xuất CSV ({payouts.length})
        </Button>
      </div>

      {scope.needsManagerScope && (
        <DealerScopeBar
          dealers={scope.dealers}
          dealerId={scope.dealerId}
          onSelect={scope.selectDealer}
        />
      )}

      {error && <Alert type="error" showIcon message={error} />}

      {!loading && payouts.length > 0 && (
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={8}>
            <Card size="small">
              <Statistic title="Tổng đã thanh toán (PAID)" value={vnd(String(totalPaidVnd))} />
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card size="small">
              <Statistic title="Đang chờ duyệt / chi" value={vnd(String(totalPendingVnd))} />
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card size="small">
              <Statistic
                title="Tỷ lệ giải ngân"
                value={`${paidPayouts.length}/${payouts.length} đợt`}
                styles={{ content: { color: "#003F87" } }}
              />
            </Card>
          </Col>
        </Row>
      )}

      <Card>
        <Table<SellerPayout>
          rowKey="id"
          columns={PAYOUT_COLUMNS}
          dataSource={loading ? [] : payouts}
          scroll={{ x: 720 }}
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
