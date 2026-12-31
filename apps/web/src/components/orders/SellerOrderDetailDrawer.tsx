"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Drawer, Skeleton } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { sellingOrderDetailApiPath, type OrderDetail } from "@/lib/order-detail";
import { sellerToken } from "@/app/seller/_shared";
import { OrderDetailBody } from "@/components/orders/OrderDetailBody";

export interface SellerOrderDetailDrawerProps {
  orderId: string | null;
  dealerId?: string;
  open: boolean;
  onClose: () => void;
}

export function SellerOrderDetailDrawer({ orderId, dealerId, open, onClose }: SellerOrderDetailDrawerProps) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!open || !orderId) {
      setDetail(null);
      setError("");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setDetail(null);
    apiFetch<OrderDetail>(sellingOrderDetailApiPath(orderId, dealerId), { token: sellerToken() })
      .then((data) => {
        if (!cancelled) setDetail(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, orderId, dealerId, reloadKey]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={720}
      title="Chi tiết đơn hàng"
      destroyOnHidden
    >
      <div className="space-y-4">
        {loading && (
          <div role="status" aria-busy="true" aria-label="Đang tải chi tiết đơn hàng">
            <Skeleton active title={false} paragraph={{ rows: 10 }} />
          </div>
        )}
        {!loading && error && (
          <Alert
            role="alert"
            type="error"
            showIcon
            title={error}
            action={
              <Button
                className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]"
                onClick={() => setReloadKey((key) => key + 1)}
              >
                Thử lại
              </Button>
            }
          />
        )}
        {!loading && !error && detail && (
          <>
            <OrderDetailBody detail={detail} />
            <div className="flex justify-end">
              <Button
                type="primary"
                className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]"
                onClick={onClose}
              >
                Đóng
              </Button>
            </div>
          </>
        )}
      </div>
    </Drawer>
  );
}
