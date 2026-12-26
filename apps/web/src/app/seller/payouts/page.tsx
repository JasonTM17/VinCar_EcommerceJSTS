"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Row, Skeleton, Statistic, Table, Typography } from "antd";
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
  type SellerPayout,
  buildSellingPath,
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
    title: "Mã chi trả",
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
      setPayouts(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const paidPayouts = payouts.filter((p) => p.status === "PAID");
  const pendingPayouts = payouts.filter((p) => p.status === "PENDING" || p.status === "APPROVED");
  // Money is BigInt VND end-to-end; malformed values fall back to 0n instead of throwing.
  const sumAmount = (rows: SellerPayout[]): bigint =>
    rows.reduce((sum, p) => {
      try {
        return sum + BigInt(String(p.amountVnd ?? "0").trim() || "0");
      } catch {
        return sum;
      }
    }, 0n);

  const totalPaidVnd = sumAmount(paidPayouts);
  const totalPendingVnd = sumAmount(pendingPayouts);

  const exportCsv = () => {
    downloadCsvFile(
      `lacviet-chi-tra-${scopeDealerId ?? "seller"}.csv`,
      ["Ma_Payout", "Ky_Bat_Dau", "Ky_Ket_Thuc", "So_Tien_VND", "Trang_Thai", "Ghi_Chu", "Ngay_Tao"],
      payouts.map((p) => [p.id, p.periodStart, p.periodEnd, p.amountVnd, p.status, p.note ?? "", p.createdAt]),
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
            Thanh toán &amp; Đối soát hoa hồng
          </Typography.Title>
          <Typography.Text type="secondary">
            Lịch sử các đợt chi trả hoa hồng từ nền tảng Lạc Việt EV.
          </Typography.Text>
        </div>
        <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={payouts.length === 0}>
          Xuất CSV ({payouts.length})
        </Button>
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

      {!loading && payouts.length > 0 && (
        <Row gutter={[16, 16]}>
          <Col xs={24} sm={8}>
            <Card size="small">
              <Statistic title="Tổng đã thanh toán" value={vnd(totalPaidVnd)} />
            </Card>
          </Col>
          <Col xs={24} sm={8}>
            <Card size="small">
              <Statistic title="Đang chờ duyệt / chi" value={vnd(totalPendingVnd)} />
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
              <TableEmpty
                title="Chưa có đợt thanh toán nào."
                hint="Các đợt thanh toán từ nền tảng sẽ xuất hiện tại đây khi được tạo."
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}
