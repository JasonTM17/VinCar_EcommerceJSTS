import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Giỏ hàng",
  description: "Xem xe đã thêm vào giỏ, ưu đãi đang áp dụng và gợi ý xe tiếp theo phù hợp với bạn.",
  robots: {
    index: false,
    follow: false,
  },
  alternates: {
    canonical: "./",
  },
};

export default function CartLayout({ children }: { children: ReactNode }) {
  return children;
}
