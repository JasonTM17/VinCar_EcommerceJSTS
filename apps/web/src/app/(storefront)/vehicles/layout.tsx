import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Danh sách xe điện Lạc Việt EV — Giá, cấu hình, so sánh",
  description:
    "Khám phá danh sách xe điện Lạc Việt EV mới nhất với giá niêm yết, thông số kỹ thuật theo từng phiên bản và công cụ so sánh để chọn mẫu xe phù hợp nhất.",
  alternates: {
    canonical: "./",
  },
};

export default function VehiclesLayout({ children }: { children: ReactNode }) {
  return children;
}
