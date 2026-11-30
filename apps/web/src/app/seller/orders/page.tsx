"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Card, Empty, Segmented, Skeleton, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { apiFetch } from "@/lib/api";
import { SellerGuard } from "@/app/seller/SellerGuard";
import {
  type SellerOrder,
  formatDateTime,
  sellerToken,
  shortId,
  statusTag,
  vnd,
} from "@/app/seller/_shared";

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "TẤT CẢ" },
  { value: "PENDING_DEPOSIT", label: "PENDING_DEPOSIT" },
  { value: "DEPOSIT_PAID", label: "DEPOSIT_PAID" },
  { value: "DELIVERED", label: "DELIVERED" },
  { value: "CANCELLED", label: "CANCELLED" },
];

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
    title: "Coupon",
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
  const [status, setStatus] = useState("");
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerOrder[]>(
        status ? `/selling/orders?status=${encodeURIComponent(status)}` : "/selling/orders",
        { token: sellerToken() }
      );
      setOrders(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 4 }}>
          Đơn hàng
        </Typography.Title>
        <Typography.Text type="secondary">
          Theo dõi và quản lý toàn bộ đơn hàng của đại lý.
        </Typography.Text>
      </div>

      {error && <Alert type="error" showIcon message={error} />}

      <Segmented
        options={STATUS_FILTERS}
        value={status}
        onChange={(value) => setStatus(String(value))}
        aria-label="Lọc đơn hàng theo trạng thái"
      />

      <Card>
        <Table<SellerOrder>
          rowKey="id"
          columns={ORDER_COLUMNS}
          dataSource={loading ? [] : orders}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải đơn hàng">
                <Skeleton active title={false} paragraph={{ rows: 6 }} />
              </div>
            ) : (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  <>
                    <div style={{ fontWeight: 600 }}>Chưa có đơn hàng nào trong trạng thái này.</div>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Hãy thử chọn trạng thái khác, hoặc chờ đơn hàng mới từ khách hàng.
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
