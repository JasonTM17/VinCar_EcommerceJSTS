import type { ReactNode } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Gợi ý xe phù hợp",
  description:
    "Trả lời vài câu hỏi về ngân sách và nhu cầu sử dụng để nhận gợi ý mẫu xe điện phù hợp nhất với gia đình bạn.",
  alternates: {
    canonical: "./",
  },
};

export default function RecommendLayout({ children }: { children: ReactNode }) {
  return children;
}
