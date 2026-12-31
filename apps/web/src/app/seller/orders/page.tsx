"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Col, Input, Popconfirm, Row, Segmented, Skeleton, Space, Statistic, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { DownloadOutlined, SearchOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import { orderDeliveryApiPath } from "@/lib/order-delivery";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { SellerOrderDetailDrawer } from "@/components/orders/SellerOrderDetailDrawer";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  type SellerOrder,
  buildSellingPath,
  count,
  formatDateTime,
  sellerToken,
  shortId,
  statusTag,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "PENDING_DEPOSIT", label: "Chờ đặt cọc" },
  { value: "DEPOSIT_PAID", label: "Đã đặt cọc" },
  { value: "ALLOCATED", label: "Đã phân bổ xe" },
  { value: "DELIVERED", label: "Đã giao xe" },
  { value: "CANCELLED", label: "Đã hủy" },
];

/** Parses a money string into BigInt; malformed values fall back to 0n instead of throwing. */
function safeBigInt(value: string | number | null | undefined): bigint {
  try {
    return BigInt(String(value ?? "0").trim() || "0");
  } catch {
    return 0n;
  }
}

const ORDER_COLUMNS: TableColumnsType<SellerOrder> = [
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
    title: "Chiết khấu",
    dataIndex: "discountVnd",
    key: "discountVnd",
    align: "right",
    render: (value: string) => vnd(value),
  },
  {
    title: "Mã giảm giá",
    key: "coupon",
    render: (_value: unknown, order: SellerOrder) => (
      <Typography.Text code>{order.couponRedemption?.coupon.code ?? "—"}</Typography.Text>
    ),
  },
  {
    title: "Cọc",
    dataIndex: "depositVnd",
    key: "depositVnd",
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

export default function SellerOrdersPage() {
  return (
    <SellerGuard>
      <SellerOrdersContent />
    </SellerGuard>
  );
}

function SellerOrdersContent() {
  const { message } = App.useApp();
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [status, setStatus] = useState("");
  const [searchText, setSearchText] = useState("");
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [deliveringId, setDeliveringId] = useState<string | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerOrder[]>(
        buildSellingPath("/selling/orders", scopeDealerId, status ? { status } : undefined),
        { token: sellerToken() },
      );
      setOrders(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * ALLOCATED -> DELIVERED is the only order mutation offered in this queue.
   * The server response replaces the row; when a status filter is active the
   * delivered row leaves that view instead of violating the filter.
   */
  async function confirmDelivery(order: SellerOrder) {
    if (order.status !== "ALLOCATED") return;
    setDeliveringId(order.id);
    try {
      const updated = await apiFetch<SellerOrder>(orderDeliveryApiPath(order.id, scopeDealerId), {
        method: "POST",
        token: sellerToken(),
        body: JSON.stringify({}),
      });
      setOrders((current) =>
        current
          .map((row) => (row.id === order.id ? { ...row, ...updated } : row))
          .filter((row) => !status || row.status === status),
      );
      void message.success("Đã xác nhận giao xe.");
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
      void load();
    } finally {
      setDeliveringId(null);
    }
  }

  const filteredOrders = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.id.toLowerCase().includes(q) ||
        (o.couponRedemption?.coupon.code ?? "").toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q),
    );
  }, [orders, searchText]);

  const summary = useMemo(() => {
    let totalAmount = 0n;
    let totalDeposit = 0n;
    let totalDiscount = 0n;
    for (const o of filteredOrders) {
      totalAmount += safeBigInt(o.amountVnd);
      totalDeposit += safeBigInt(o.depositVnd);
      totalDiscount += safeBigInt(o.discountVnd);
    }
    return {
      count: filteredOrders.length,
      totalAmount: totalAmount.toString(),
      totalDeposit: totalDeposit.toString(),
      totalDiscount: totalDiscount.toString(),
    };
  }, [filteredOrders]);

  const orderColumns: TableColumnsType<SellerOrder> = [
    ...ORDER_COLUMNS,
    {
      title: "Thao tác",
      key: "actions",
      render: (_value: unknown, order: SellerOrder) => (
        <Space size={8} wrap>
          <Button
            size="small"
            className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            onClick={(event) => {
              event.stopPropagation();
              setDetailOrderId(order.id);
            }}
          >
            Xem chi tiết
          </Button>
          {order.status === "ALLOCATED" ? (
            <Popconfirm
              title="Xác nhận đã bàn giao xe cho khách?"
              okText="Xác nhận giao xe"
              cancelText="Hủy"
              onConfirm={() => void confirmDelivery(order)}
            >
              <Button type="primary" size="small" loading={deliveringId === order.id}>
                Xác nhận giao xe
              </Button>
            </Popconfirm>
          ) : null}
        </Space>
      ),
    },
  ];

  const exportCsv = () => {
    downloadCsvFile(
      `lacviet-orders-${scopeDealerId ?? "seller"}-${status || "all"}.csv`,
      ["Ma_Don", "Trang_Thai", "Gia_Tri_VND", "Chiet_Khau_VND", "Ma_Giam_Gia", "Tien_Coc_VND", "Ngay_Tao"],
      filteredOrders.map((o) => [
        o.id,
        o.status,
        o.amountVnd,
        o.discountVnd,
        o.couponRedemption?.coupon.code ?? "",
        o.depositVnd,
        o.createdAt,
      ]),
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
            Đơn hàng &amp; Doanh số chi tiết
          </Typography.Title>
          <Typography.Text type="secondary">
            Theo dõi, tìm kiếm và xuất báo cáo toàn bộ đơn hàng của Showroom.
          </Typography.Text>
        </div>
        <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={filteredOrders.length === 0}>
          Xuất CSV ({filteredOrders.length})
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

      {!loading && (
        <Row gutter={[16, 16]}>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Số đơn khớp" value={count(summary.count)} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Tổng giá trị đơn" value={vnd(summary.totalAmount)} styles={{ content: { fontSize: 16, fontWeight: 700 } }} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Tổng tiền cọc" value={vnd(summary.totalDeposit)} styles={{ content: { fontSize: 16, fontWeight: 700 } }} />
            </Card>
          </Col>
          <Col xs={12} md={6}>
            <Card size="small">
              <Statistic title="Tổng chiết khấu" value={vnd(summary.totalDiscount)} styles={{ content: { fontSize: 16, fontWeight: 700 } }} />
            </Card>
          </Col>
        </Row>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segmented
            options={STATUS_FILTERS}
            value={status}
            onChange={(value) => setStatus(String(value))}
            aria-label="Lọc đơn hàng theo trạng thái"
          />
        </div>
        <Space>
          <Input.Search
            enterButton={<><span className="sr-only">Tìm kiếm</span><SearchOutlined aria-hidden="true" /></>}
            allowClear
            placeholder="Tìm mã đơn hoặc mã giảm giá..."
            aria-label="Tìm kiếm đơn hàng"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 250 }}
          />
        </Space>
      </div>

      <Card>
        <Table<SellerOrder>
          rowKey="id"
          columns={orderColumns}
          dataSource={loading ? [] : filteredOrders}
          scroll={{ x: 760 }}
          onRow={(record) => ({
            onClick: (event) => {
              const target = event.target as HTMLElement | null;
              if (target?.closest('button, a, input, select, textarea, [role="button"]')) return;
              setDetailOrderId(record.id);
            },
            style: { cursor: "pointer" },
          })}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải đơn hàng">
                <Skeleton active title={false} paragraph={{ rows: 6 }} />
              </div>
            ) : (
              <TableEmpty
                title="Chưa có đơn hàng nào khớp bộ lọc."
                hint="Hãy thử đổi trạng thái hoặc từ khóa tìm kiếm."
              />
            ),
          }}
        />
      </Card>

      <SellerOrderDetailDrawer
        orderId={detailOrderId}
        dealerId={scopeDealerId}
        open={Boolean(detailOrderId)}
        onClose={() => setDetailOrderId(null)}
      />
    </div>
  );
}
