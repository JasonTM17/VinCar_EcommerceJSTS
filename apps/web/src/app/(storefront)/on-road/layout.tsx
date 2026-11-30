import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Phí lăn bánh theo tỉnh",
  description:
    "Tính phí lăn bánh xe điện theo từng tỉnh thành gồm lệ phí trước bạ, đăng kiểm, bảo hiểm và phí đường bộ trước khi mua xe.",
  alternates: {
    canonical: "./",
  },
};

export default function OnRoadLayout({ children }: { children: ReactNode }) {
  return children;
}
