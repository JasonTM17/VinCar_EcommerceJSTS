"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Button, Card, Space, Spin, Typography } from "antd";
import { LockOutlined, StopOutlined, WarningOutlined } from "@ant-design/icons";
import { apiFetch, ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { sellerToken } from "@/app/seller/_shared";
import { useAuth } from "@/hooks/useAuth";

type GuardStatus = "checking" | "anonymous" | "unauthorized" | "forbidden" | "error" | "allowed";

export function SellerGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { logout } = useAuth();
  const [status, setStatus] = useState<GuardStatus>("checking");
  const [probeError, setProbeError] = useState("");
  const guardNext = useCallback(
    () => `${pathname || "/seller"}${typeof window !== "undefined" ? window.location.search : ""}`,
    [pathname],
  );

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
      const rawUser = localStorage.getItem(STORAGE_KEYS.user);
      role = rawUser ? String((JSON.parse(rawUser) as { role?: string }).role ?? "") : "";
    } catch {
      role = "";
    }

    // Fail-closed: only a 2xx from the guarded /selling endpoint allows the
    // page through. 401/403 prove the server rejected the token/role; any
    // other failure (5xx, timeout, network) is an unknown state and must NOT
    // be treated as access.
    try {
      if (role === "DEALER_MANAGER" || role === "SELLER") {
        // These roles deliberately probe without dealerId: the backend resolves
        // their bound dealer and fail-closes unbound accounts, avoiding false
        // 403s when another dealer sorts first.
        await apiFetch<unknown>("/selling/overview", { token });
      } else {
        // ADMIN has no server-side default dealer, so the probe must carry an
        // explicit dealerId. Unknown/corrupt local role state uses the same
        // conservative probe: the endpoint still makes the final authorization
        // decision, while a valid ADMIN is not rejected just because the cached
        // profile is missing.
        const dealers = await apiFetch<Array<{ id: string }>>("/dealers", { token });
        const firstId = Array.isArray(dealers) && dealers.length > 0 ? dealers[0].id : "";
        if (!firstId) throw new Error("Không tải được danh sách đại lý để kiểm tra quyền.");
        await apiFetch<unknown>(`/selling/overview?dealerId=${encodeURIComponent(firstId)}`, { token });
      }
      setStatus("allowed");
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        // Expired/revoked session: clear the dead token instead of labelling
        // it a role-permission problem and leaving the header signed in.
        logout();
        setStatus("unauthorized");
        return;
      }
      if (err instanceof ApiError && err.status === 403) {
        setStatus("forbidden");
        return;
      }
      setProbeError(apiErrorMessageVi(err));
      setStatus("error");
    }
  }, [logout]);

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
        <Typography.Title level={2} style={{ marginTop: 16, marginBottom: 4 }}>
          Yêu cầu đăng nhập
        </Typography.Title>
        <Typography.Text type="secondary">
          Vui lòng đăng nhập để tiếp tục vào cổng người bán.
        </Typography.Text>
        <Space className="mt-6" size={12}>
          <Button href="/">Về cửa hàng</Button>
          <Button type="primary" href={`/login?next=${encodeURIComponent(guardNext())}`}>
            Đăng nhập
          </Button>
        </Space>
      </Card>
    );
  }

  if (status === "unauthorized") {
    return (
      <Card className="mx-auto max-w-md text-center" styles={{ body: { padding: 32 } }}>
        <LockOutlined style={{ fontSize: 40, color: "#94a3b8" }} aria-hidden="true" />
        <Typography.Title level={2} style={{ marginTop: 16, marginBottom: 4 }}>
          Phiên đăng nhập đã hết hạn
        </Typography.Title>
        <Typography.Text type="secondary">
          Vui lòng đăng nhập lại để tiếp tục vào cổng người bán.
        </Typography.Text>
        <Space className="mt-6" size={12}>
          <Button href="/">Về cửa hàng</Button>
          <Button type="primary" href={`/login?next=${encodeURIComponent(guardNext())}`}>
            Đăng nhập lại
          </Button>
        </Space>
      </Card>
    );
  }

  if (status === "forbidden") {
    return (
      <Card className="mx-auto max-w-md text-center" styles={{ body: { padding: 32 } }}>
        <StopOutlined style={{ fontSize: 40, color: "#dc2626" }} aria-hidden="true" />
        <Typography.Title level={2} style={{ marginTop: 16, marginBottom: 4 }}>
          Không có quyền truy cập
        </Typography.Title>
        <Typography.Text type="danger">
          Tài khoản của bạn không có quyền người bán.
        </Typography.Text>
        <Space className="mt-6" size={12}>
          <Button href="/">Về cửa hàng</Button>
          <Button type="primary" href={`/login?next=${encodeURIComponent(guardNext())}`}>
            Đổi tài khoản
          </Button>
        </Space>
      </Card>
    );
  }

  if (status === "error") {
    return (
      <Card className="mx-auto max-w-md text-center" styles={{ body: { padding: 32 } }}>
        <WarningOutlined style={{ fontSize: 40, color: "#d97706" }} aria-hidden="true" />
        <Typography.Title level={2} style={{ marginTop: 16, marginBottom: 4 }}>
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
          <Button href={`/login?next=${encodeURIComponent(guardNext())}`}>
            Đăng nhập lại
          </Button>
          <Button href="/">Về cửa hàng</Button>
        </Space>
      </Card>
    );
  }

  return <>{children}</>;
}
