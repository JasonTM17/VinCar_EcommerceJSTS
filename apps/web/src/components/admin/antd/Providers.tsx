"use client";

import type { ReactNode } from "react";
import { App, ConfigProvider } from "antd";
import viVN from "antd/locale/vi_VN";

/**
 * Nền tảng antd dùng chung toàn ứng dụng:
 * - ConfigProvider: theme Lạc Việt EV (xanh #003F87, bo góc 10, kế thừa font thân trang)
 *   + locale vi-VN cho mọi component antd.
 * - Bọc trong <App> để message/notification/Modal.confirm nhận đúng theme,
 *   và cho phép các trang dùng App.useApp() để lấy message API.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider
      locale={viVN}
      theme={{
        token: {
          colorPrimary: "#003F87",
          colorInfo: "#00B4D8",
          borderRadius: 10,
          fontFamily: "inherit",
        },
      }}
    >
      <App>{children}</App>
    </ConfigProvider>
  );
}
