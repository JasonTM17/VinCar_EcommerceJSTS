import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Hệ thống showroom trên toàn quốc",
  description:
    "Tìm hệ thống showroom Lạc Việt EV gần nhất trên toàn quốc để xem xe thực tế, lái thử và được đội ngũ chuyên viên tư vấn tận tình.",
  alternates: {
    canonical: "./",
  },
};

export default function DealersLayout({ children }: { children: ReactNode }) {
  return children;
}
