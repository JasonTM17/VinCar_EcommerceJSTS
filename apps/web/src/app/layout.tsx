import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "LẠC VIỆT EV — Showroom Ô Tô Điện Thuần Việt",
    template: "%s | Lạc Việt EV",
  },
  description:
    "Showroom ô tô điện thuần Việt Lạc Việt EV: LV-Sport GT, LV-5 SUV, LV-7 MPV, LV-Urban C5, LV-Mini M4, LV-Cargo V9. Cấu hình xe, xoay 3D, dự toán lăn bánh và đặt cọc trực tuyến.",
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Lạc Việt EV",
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
  themeColor: "#0B0B0C",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className="scroll-smooth">
      <body className="min-h-screen bg-white text-slate-900 antialiased selection:bg-[#0066CC] selection:text-white">
        {children}
      </body>
    </html>
  );
}
