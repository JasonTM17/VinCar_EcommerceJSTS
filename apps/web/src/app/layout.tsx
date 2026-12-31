import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Be_Vietnam_Pro, Plus_Jakarta_Sans } from "next/font/google";
import { WebVitals } from "@/components/common/WebVitals";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

// Self-hosted Google Fonts (no render-blocking @import): exposed as the
// --lv-font-body / --lv-font-display CSS variables consumed by globals.css.
const bodyFont = Be_Vietnam_Pro({
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["vietnamese", "latin"],
  display: "swap",
  variable: "--lv-font-body",
});

const displayFont = Plus_Jakarta_Sans({
  weight: ["600", "700", "800"],
  subsets: ["vietnamese", "latin"],
  display: "swap",
  variable: "--lv-font-display",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "LẠC VIỆT EV — Showroom Ô Tô Điện Thuần Việt",
    template: "%s | Lạc Việt EV",
  },
  description:
    "Showroom ô tô điện thuần Việt Lạc Việt EV: LV-Sport GT, LV-5 SUV, LV-7 MPV, LV-Urban C5, LV-Mini M4, LV-Cargo V9. Cấu hình xe, xoay 3D, dự toán lăn bánh và đặt cọc trực tuyến.",
  keywords: [
    "ô tô điện",
    "xe điện Việt Nam",
    "Lạc Việt EV",
    "xe điện giá rẻ",
    "SUV điện",
    "MPV điện",
    "sedan điện",
    "cấu hình xe điện",
    "lái thử xe điện",
    "trả góp xe điện",
    "EV Vietnam",
    "electric vehicle",
  ],
  category: "automotive",
  applicationName: "Lạc Việt EV",
  authors: [{ name: "Lạc Việt EV", url: SITE_URL }],
  creator: "Lạc Việt EV",
  publisher: "Lạc Việt EV",
  formatDetection: { email: false, address: false, telephone: false },
  openGraph: {
    type: "website",
    locale: "vi_VN",
    siteName: "Lạc Việt EV",
    url: SITE_URL,
    title: "LẠC VIỆT EV — Showroom Ô Tô Điện Thuần Việt",
    description:
      "Khám phá dải xe điện thuần Việt: cấu hình 3D tương tác, dự toán chi phí lăn bánh, đặt lịch lái thử và đặt cọc trực tuyến.",
  },
  twitter: {
    card: "summary_large_image",
    title: "LẠC VIỆT EV — Showroom Ô Tô Điện Thuần Việt",
    description:
      "Khám phá dải xe điện thuần Việt: cấu hình 3D tương tác, dự toán chi phí lăn bánh, đặt lịch lái thử và đặt cọc trực tuyến.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0B0C",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="vi"
      data-scroll-behavior="smooth"
      className={`${bodyFont.variable} ${displayFont.variable} scroll-smooth`}
    >
      <body className="min-h-screen bg-white text-slate-900 antialiased selection:bg-[#0066CC] selection:text-white">
        {/* DNS-only hints stay cheap on non-3D routes; the viewer stage hoists full preconnects. */}
        <link rel="dns-prefetch" href="https://sketchfab.com" />
        <link rel="dns-prefetch" href="https://static.sketchfab.com" />
        <link rel="dns-prefetch" href="https://media.sketchfab.com" />
        {children}
        <WebVitals />
      </body>
    </html>
  );
}
