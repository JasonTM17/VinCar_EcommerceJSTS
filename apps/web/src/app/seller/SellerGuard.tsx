"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Card, Space, Spin, Typography } from "antd";
import { LockOutlined, StopOutlined } from "@ant-design/icons";
import { apiFetch, ApiError } from "@/lib/api";
import { sellerToken } from "@/app/seller/_shared";

type GuardStatus = "checking" | "anonymous" | "forbidden" | "allowed";

export function SellerGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<GuardStatus>("checking");

  useEffect(() => {
    let cancelled = false;
    const token = sellerToken();
    if (!token) {
      setStatus("anonymous");
      return;
    }
    apiFetch<unknown>("/selling/overview", { token })
      .then(() => {
        if (!cancelled) setStatus("allowed");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setStatus("forbidden");
          return;
        }
        // Transport/server errors are not permission problems: allow the page
        // through so its own data fetch can surface the error banner.
        setStatus("allowed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "checking") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-20">
        <Spin size="large" />
        <Typography.Text type="secondary" strong>
          Đang kiểm tra quyền người bán…
        </Typography.Text>
      </div>
    );
  }

  if (status === "anonymous") {
    return (
      <Card className="mx-auto max-w-md text-center" styles={{ body: { padding: 32 } }}>
        <LockOutlined style={{ fontSize: 40, color: "#94a3b8" }} aria-hidden="true" />
        <Typography.Title level={4} style={{ marginTop: 16, marginBottom: 4 }}>
          Yêu cầu đăng nhập
        </Typography.Title>
        <Typography.Text type="secondary">
          Vui lòng đăng nhập để tiếp tục vào cổng người bán.
        </Typography.Text>
        <div className="mt-6">
          <Link href={`/login?next=${encodeURIComponent(pathname || "/seller")}`}>
            <Button type="primary">Đăng nhập</Button>
          </Link>
        </div>
      </Card>
    );
  }

  if (status === "forbidden") {
    return (
      <Card className="mx-auto max-w-md text-center" styles={{ body: { padding: 32 } }}>
        <StopOutlined style={{ fontSize: 40, color: "#dc2626" }} aria-hidden="true" />
        <Typography.Title level={4} style={{ marginTop: 16, marginBottom: 4 }}>
          Không có quyền truy cập
        </Typography.Title>
        <Typography.Text type="danger">
          Tài khoản của bạn không có quyền người bán.
        </Typography.Text>
        <Space className="mt-6" size={12}>
          <Link href="/">
            <Button>Về cửa hàng</Button>
          </Link>
          <Link href={`/login?next=${encodeURIComponent(pathname || "/seller")}`}>
            <Button type="primary">Đổi tài khoản</Button>
          </Link>
        </Space>
      </Card>
    );
  }

  return <>{children}</>;
}
