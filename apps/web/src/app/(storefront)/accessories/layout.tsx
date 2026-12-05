import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Phụ kiện chính hãng",
  description:
    "Xem phụ kiện và tùy chọn chính hãng tương thích theo phiên bản Lạc Việt EV, rồi chọn trực tiếp trong cấu hình xe.",
  alternates: {
    canonical: "./",
  },
};

export default function AccessoriesLayout({ children }: { children: ReactNode }) {
  return children;
}
