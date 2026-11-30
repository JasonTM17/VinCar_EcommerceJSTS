import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { Providers } from "@/components/admin/antd/Providers";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "AutoNova — Xe điện VinFast chính hãng, mua online",
    template: "%s | AutoNova",
  },
  description:
    "Trang thương mại điện tử chính thức xe ô tô điện VinFast: VF 3, VF 5 Plus, VF 6, VF 7, VF 8, VF 9. Cấu hình xe, dự toán lăn bánh, vay trả góp và đặt cọc trực tuyến.",
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "AutoNova",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  themeColor: "#003F87",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className="scroll-smooth">
      <body className="min-h-screen bg-[#F8FAFC] text-[#191C1E] antialiased">
        <AntdRegistry>
          <Providers>{children}</Providers>
        </AntdRegistry>
      </body>
    </html>
  );
}
