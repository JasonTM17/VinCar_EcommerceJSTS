import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { SellerShell } from "@/app/seller/_shared";
import { Providers } from "@/components/admin/antd/Providers";

export const metadata = {
  title: "Cổng người bán",
  robots: { index: false, follow: false },
};

export default function SellerLayout({ children }: { children: ReactNode }) {
  return (
    <AntdRegistry>
      <Providers variant="seller">
        <SellerShell>{children}</SellerShell>
      </Providers>
    </AntdRegistry>
  );
}
