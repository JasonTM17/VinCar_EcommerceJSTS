import type { Metadata } from "next";
import Link from "next/link";
import { NewsletterUnsubscribeForm } from "@/components/common/NewsletterUnsubscribeForm";

export const metadata: Metadata = {
  title: "Hủy nhận bản tin",
  description: "Hủy đăng ký nhận bản tin ưu đãi, khuyến mãi dịp đặc biệt, lịch mở bán và sự kiện lái thử của Lạc Việt EV.",
  robots: { index: false, follow: true },
  alternates: { canonical: "./" },
};

export default function NewsletterUnsubscribePage() {
  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-14">
      <div className="max-w-2xl space-y-5">
        <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[#0066CC] block">
          Bản tin Lạc Việt EV
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-medium text-slate-950 tracking-tight">
          Hủy nhận bản tin
        </h1>
        <p className="text-sm leading-relaxed text-slate-600">
          Nhập địa chỉ email đã đăng ký để ngừng nhận thư điện tử về ưu đãi, khuyến mãi dịp đặc biệt, lịch mở bán và sự kiện lái thử.
          Bạn có thể đăng ký lại bất cứ lúc nào từ chân trang.
        </p>
        <NewsletterUnsubscribeForm />
        <p className="text-xs text-slate-500">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-full px-1 text-[#0066CC] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            ← Về trang chủ
          </Link>
        </p>
      </div>
    </main>
  );
}
