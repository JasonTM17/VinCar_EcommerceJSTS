import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "So sánh các dòng xe",
  description:
    "So sánh các dòng xe điện Lạc Việt EV về giá bán, quãng đường mỗi lần sạc, số chỗ ngồi và trang bị công nghệ để chọn đúng mẫu xe.",
  alternates: {
    canonical: "./",
  },
};

export default function CompareLayout({ children }: { children: ReactNode }) {
  return children;
}
