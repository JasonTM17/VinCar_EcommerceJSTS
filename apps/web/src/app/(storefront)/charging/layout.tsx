import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cộng đồng trạm sạc",
  description:
    "Tra cứu bản đồ cộng đồng trạm sạc xe điện, hướng dẫn lắp trạm sạc tại nhà và cập nhật mạng lưới trạm sạc nhanh trên cả nước.",
  alternates: {
    canonical: "./",
  },
};

export default function ChargingLayout({ children }: { children: ReactNode }) {
  return children;
}
