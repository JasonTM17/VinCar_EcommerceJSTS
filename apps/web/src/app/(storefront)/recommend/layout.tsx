import type { ReactNode } from "react";
import { storefrontPageMetadata } from "@/lib/seo";

export const metadata = storefrontPageMetadata({
  title: "Gợi ý xe phù hợp",
  description:
    "Trả lời vài câu hỏi về ngân sách và nhu cầu sử dụng để nhận gợi ý mẫu xe điện phù hợp nhất với gia đình bạn.",
  path: "/recommend",
});

export default function RecommendLayout({ children }: { children: ReactNode }) {
  return children;
}
