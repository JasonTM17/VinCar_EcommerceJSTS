"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button, Card, Space, Spin, Typography } from "antd";
import { LockOutlined, StopOutlined, WarningOutlined } from "@ant-design/icons";
import { apiFetch, ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { sellerToken } from "@/app/seller/_shared";

type GuardStatus = "checking" | "anonymous" | "forbidden" | "error" | "allowed";

export function SellerGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<GuardStatus>("checking");
  const [probeError, setProbeError] = useState("");

  const verify = useCallback(async () => {
    const token = sellerToken();
    if (!token) {
      setStatus("anonymous");
      return;
    }
    setStatus("checking");
    setProbeError("");

    let role = "";
    try {
      const rawUser = localStorage.getItem("autonova_user");
      role = rawUser ? String((JSON.parse(rawUser) as { role?: string }).role ?? "") : "";
    } catch {
      role = "";
    }

    // Fail-closed: only a 2xx from the guarded /selling endpoint allows the
    // page through. 401/403 prove the server rejected the token/role; any
    // other failure (5xx, timeout, network) is an unknown state and must NOT
    // be treated as access.
    try {
      if (role === "ADMIN" || role === "DEALER_MANAGER") {
        const dealers = await apiFetch<Array<{ id: string }>>("/dealers", { token });
        const firstId = Array.isArray(dealers) && dealers.length > 0 ? dealers[0].id : "";
        if (!firstId) throw new Error("Không tải được danh sách đại lý để kiểm tra quyền.");
        await apiFetch<unknown>(`/selling/overview?dealerId=${encodeURIComponent(firstId)}`, { token });
      } else {
        await apiFetch<unknown>("/selling/overview", { token });
      }
      setStatus("allowed");
    } catch (err: unknown) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setStatus("forbidden");
        return;
      }
      setProbeError(apiErrorMessageVi(err));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void verify();
  }, [verify]);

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

  if (status === "error") {
    return (
      <Card className="mx-auto max-w-md text-center" styles={{ body: { padding: 32 } }}>
        <WarningOutlined style={{ fontSize: 40, color: "#d97706" }} aria-hidden="true" />
        <Typography.Title level={4} style={{ marginTop: 16, marginBottom: 4 }}>
          Không thể kiểm tra quyền truy cập
        </Typography.Title>
        <Typography.Text type="secondary">
          Máy chủ chưa xác nhận được quyền người bán của bạn. Vì lý do an toàn, cổng này chưa được mở.
        </Typography.Text>
        {probeError && (
          <Typography.Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8, marginBottom: 0 }}>
            {probeError}
          </Typography.Paragraph>
        )}
        <Space className="mt-6" size={12}>
          <Button type="primary" onClick={() => void verify()}>
            Thử lại
          </Button>
          <Link href={`/login?next=${encodeURIComponent(pathname || "/seller")}`}>
            <Button>Đăng nhập lại</Button>
          </Link>
        </Space>
      </Card>
    );
  }

  return <>{children}</>;
}
