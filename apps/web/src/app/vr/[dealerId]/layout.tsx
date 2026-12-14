import type { ReactNode } from "react";

import type { Metadata } from "next";

// The /vr/[dealerId] stage is an embed target (iframed by the storefront
// Showroom VR dialog) — it must never be indexed or canonicalized.
export const metadata: Metadata = {
  title: "Showroom ảo",
  description: "Trải nghiệm xe 3D tại showroom Lạc Việt EV.",
  robots: { index: false, follow: false },
};

export default function VrLayout({ children }: { children: ReactNode }) {
  return children;
}
