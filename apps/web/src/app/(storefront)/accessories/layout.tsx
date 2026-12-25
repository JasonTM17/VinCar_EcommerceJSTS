import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Phụ kiện chính hãng",
  description:
    "Xem phụ kiện và tùy chọn chính hãng tương thích theo phiên bản Lạc Việt EV, rồi chọn trực tiếp trong cấu hình xe.",
  path: "/accessories",
});

export default function AccessoriesLayout({ children }: { children: ReactNode }) {
  return children;
}
