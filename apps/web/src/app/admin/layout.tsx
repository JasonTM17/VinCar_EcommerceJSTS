import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { AdminShell } from "@/components/admin/AdminShell";
import { Providers } from "@/components/admin/antd/Providers";

export const metadata: Metadata = {
  title: "Quản trị",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AntdRegistry>
      <Providers>
        <AdminShell>{children}</AdminShell>
      </Providers>
    </AntdRegistry>
  );
}
