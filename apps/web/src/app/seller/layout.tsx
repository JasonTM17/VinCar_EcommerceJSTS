import type { ReactNode } from "react";
import { SellerShell } from "@/app/seller/_shared";

export const metadata = {
  title: "Cổng người bán",
  robots: { index: false, follow: false },
};

export default function SellerLayout({ children }: { children: ReactNode }) {
  return <SellerShell>{children}</SellerShell>;
}
