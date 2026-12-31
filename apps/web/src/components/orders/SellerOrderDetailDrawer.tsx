"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Drawer, Popconfirm, Skeleton } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { orderDeliveryApiPath } from "@/lib/order-delivery";
import { sellingOrderDetailApiPath, type OrderDetail } from "@/lib/order-detail";
import { sellerToken } from "@/app/seller/_shared";
import { OrderDetailBody } from "@/components/orders/OrderDetailBody";
import { OrderAiPanel } from "@/components/orders/OrderAiPanel";
import {
  buildSellerDeliverBody,
  canSellerDeliverOrder,
} from "@/components/orders/OrderDetailActions";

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
  const [deliverBusy, setDeliverBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const deliverLockRef = useRef(false);

  useEffect(() => {
    if (!open || !orderId) {
      setDetail(null);
      setError("");
      setLoading(false);
      setDeliverBusy(false);
      setActionError("");
      deliverLockRef.current = false;
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setActionError("");
    deliverLockRef.current = false;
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

  async function confirmDelivery() {
    if (!detail || deliverBusy || deliverLockRef.current) return;
    const token = sellerToken();
    if (!token) {
      setActionError("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để xác nhận giao xe.");
      return;
    }
    deliverLockRef.current = true;
    setDeliverBusy(true);
    setActionError("");
    try {
      await apiFetch(orderDeliveryApiPath(detail.id, dealerId || detail.dealerId), {
        method: "POST",
        token,
        body: JSON.stringify(buildSellerDeliverBody()),
      });
      setReloadKey((key) => key + 1);
    } catch (err: unknown) {
      setActionError(apiErrorMessageVi(err));
    } finally {
      deliverLockRef.current = false;
      setDeliverBusy(false);
    }
  }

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
            <OrderAiPanel
              surface="seller"
              orderId={detail.id}
              token={sellerToken()}
              dealerId={dealerId || detail.dealerId}
            />
            {actionError ? (
              <Alert role="alert" type="error" showIcon title={actionError} />
            ) : null}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canSellerDeliverOrder(detail.status) ? (
                <Popconfirm
                  title="Xác nhận đã bàn giao xe cho khách?"
                  description="Đơn hàng sẽ chuyển sang trạng thái Đã giao xe."
                  okText="Xác nhận giao xe"
                  cancelText="Hủy"
                  disabled={deliverBusy}
                  onConfirm={() => void confirmDelivery()}
                >
                  <Button
                    type="primary"
                    loading={deliverBusy}
                    disabled={deliverBusy}
                    className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#0066CC]"
                  >
                    Xác nhận giao xe
                  </Button>
                </Popconfirm>
              ) : null}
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
