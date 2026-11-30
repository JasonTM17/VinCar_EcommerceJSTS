import type { ReactNode } from "react";
import type { Metadata } from "next";

// Generic metadata only: no data access here. The page itself renders the
// Product JSON-LD with name, image, price and offers for each vehicle.
export const metadata: Metadata = {
  title: "Xe điện Lạc Việt EV — Thông số, giá và đặt cọc",
  description:
    "Xem thông số kỹ thuật, giá bán và các phiên bản của từng mẫu xe điện Lạc Việt EV, đặt cọc trực tuyến hoặc đăng ký lái thử nhanh chóng.",
};

export default function VehicleDetailLayout({ children }: { children: ReactNode }) {
  return children;
}
