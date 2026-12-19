"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ArrowRight, BatteryCharging, Calendar, MapPin, ShieldCheck, Zap } from "lucide-react";
import { CAMPAIGN_ASSETS } from "@/lib/car-assets";

const HIGHLIGHTS = [
  {
    icon: Zap,
    stat: "3,1 giây",
    label: "Tăng tốc 0 – 100 km/h",
    desc: "Mô-men xoắn tức thì từ hai mô-tơ điện hiệu suất cao lên tới 450 HP — phản hồi chân ga mượt mà không độ trễ.",
  },
  {
    icon: BatteryCharging,
    stat: "22 phút",
    label: "Sạc nhanh VIETCHARGE 10–80%",
    desc: "Quãng đường di chuyển thực tế lên đến 540 km/lần sạc, kết nối 150.000+ trụ sạc siêu nhanh trên toàn quốc.",
  },
  {
    icon: ShieldCheck,
    stat: "0 VNĐ",
    label: "Lệ phí trước bạ & Bảo hành 10 năm",
    desc: "Hưởng trọn ưu đãi thuế trước bạ 0% cho xe thuần điện cùng gói bảo dưỡng và cứu hộ pin 24/7 chính hãng.",
  },
  {
    icon: MapPin,
    stat: "30 giây",
    label: "Đặt lịch lái thử & Tư vấn 1:1",
    desc: "Trải nghiệm thực tế xe ngay tại Showroom gần nhà bạn cùng chuyên viên tư vấn tài chính trả góp tối ưu.",
  },
];

export function HomeCampaignSection() {
  const filmRef = useRef<HTMLVideoElement>(null);
  const userPausedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const film = filmRef.current;
    if (!film) return;
    film.muted = true;
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const saveData = Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    let motionAllowed = !motionQuery.matches;
    let inView = false;

    // preload="none" keeps the 4 MB film out of the initial homepage load.
    // Only an approaching viewport (or an explicit play click) may fetch it.
    const playIfAllowed = () => {
      if (!inView || !motionAllowed || saveData || userPausedRef.current) return;
      void film.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    };
    const onMotionChange = () => {
      motionAllowed = !motionQuery.matches;
      if (!motionAllowed) {
        film.pause();
        setPlaying(false);
      } else {
        playIfAllowed();
      }
    };
    motionQuery.addEventListener("change", onMotionChange);

    if (!("IntersectionObserver" in window)) {
      inView = true;
      playIfAllowed();
      return () => {
        motionQuery.removeEventListener("change", onMotionChange);
        film.pause();
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        inView = entry.isIntersecting;
        if (inView) {
          playIfAllowed();
        } else {
          // Automatic pausing does not count as a user pause: returning to the
          // film may resume it, while an explicit pause remains respected.
          film.pause();
          setPlaying(false);
        }
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(film);
    return () => {
      observer.disconnect();
      motionQuery.removeEventListener("change", onMotionChange);
      film.pause();
    };
  }, []);

  function togglePlay() {
    const film = filmRef.current;
    if (!film) return;
    if (film.paused) {
      userPausedRef.current = false;
      void film.play().then(() => setPlaying(true)).catch(() => {});
    } else {
      userPausedRef.current = true;
      film.pause();
      setPlaying(false);
    }
  }

  function toggleMute() {
    const film = filmRef.current;
    if (!film) return;
    film.muted = !film.muted;
    setMuted(film.muted);
  }

  function handleFilmKeyDown(event: KeyboardEvent<HTMLVideoElement>) {
    if (event.repeat) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      togglePlay();
    } else if (event.key.toLowerCase() === "m") {
      event.preventDefault();
      toggleMute();
    }
  }

  return (
    <section className="bg-white text-slate-900 py-20 px-6 lg:px-16 border-b border-slate-200/80">
      <div className="max-w-[1440px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center mb-16">
          <div className="lg:col-span-6 space-y-5">
            <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold block">
              LẠC VIỆT EV trong kỷ nguyên điện hóa
            </span>
            <h2 className="font-display text-4xl sm:text-5xl text-slate-950 leading-[1.12] font-medium">
              Thiết kế để chinh phục ngay từ cái nhìn đầu tiên
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
              Tham khảo chuẩn mực trình diễn xe sang Châu Âu: chúng tôi tách riêng từng phân khúc ô tô điện theo{" "}
              <strong className="font-semibold text-slate-900">số hành khách</strong> và{" "}
              <strong className="font-semibold text-slate-900">khối lượng thực tải</strong>, giúp bạn chọn đúng mẫu xe tối ưu chi phí mà vẫn tận hưởng công nghệ dẫn đầu.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/vehicles/lv-sport-gt"
                className="px-6 py-3.5 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold tracking-wider transition inline-flex items-center space-x-2"
              >
                <span>Trải nghiệm mô hình 3D xoay 360°</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/test-drive?model=lv-sport-gt"
                className="px-6 py-3.5 rounded-full border border-slate-300 hover:border-slate-950 text-slate-800 text-xs font-semibold tracking-wider transition inline-flex items-center space-x-2"
              >
                <Calendar className="w-4 h-4 text-[#0066CC]" />
                <span>Đăng ký lái thử ngay</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <Link
              href="/vehicles/lv-sport-gt"
              className="group block bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:shadow-xl transition"
            >
              <div className="aspect-[16/9] flex items-center justify-center overflow-hidden bg-white">
                <img
                  src="/assets/cars/lv-sport-gt.webp"
                  alt="Lạc Việt LV-Sport GT"
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-contain group-hover:scale-105 transition duration-500"
                />
              </div>
              <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-950">
                  Lạc Việt LV-Sport GT • 2 hành khách • Thực tải 220 kg
                </span>
                <span className="text-[#0066CC] font-semibold inline-flex items-center gap-1">
                  <span>Khám phá ngay</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-14">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="rounded-3xl border border-slate-200 bg-[#FAFAFA] p-6 hover:border-[#0066CC]/40 transition"
              >
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-[#0066CC] flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="font-display text-3xl font-semibold text-slate-950">{item.stat}</div>
                <div className="text-xs font-bold text-slate-900 mt-1">{item.label}</div>
                <p className="text-xs text-slate-600 mt-2 leading-relaxed">{item.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="rounded-3xl overflow-hidden border border-slate-200 bg-[#0B0B0C] text-[#F5F3EE] grid grid-cols-1 lg:grid-cols-12 items-center">
          <div className="lg:col-span-5 p-8 lg:p-10 space-y-4">
            <span className="text-[11px] uppercase tracking-[0.22em] text-[#C9C5BD] font-semibold block">
              Phim giới thiệu thương hiệu
            </span>
            <h3 className="font-display text-3xl font-medium text-[#F5F3EE] leading-snug">
              Nghệ thuật chế tác điện hóa thuần Việt
            </h3>
            <p className="text-xs sm:text-sm text-[#F5F3EE]/75 leading-relaxed font-light">
              Từ đường nét khí động học đến không gian nội thất tinh giản, mỗi chiếc xe LẠC VIỆT EV được tinh chỉnh cho trải nghiệm êm ái trên mọi cung đường Việt Nam.
            </p>
            <div className="pt-2">
              <Link
                href="/vehicles"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#C9C5BD] text-[#0B0B0C] text-xs font-semibold hover:bg-[#F5F3EE] transition"
              >
                <span>Khám phá bộ sưu tập</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
          <div className="relative lg:col-span-7 overflow-hidden rounded-b-3xl bg-black lg:rounded-b-none lg:rounded-r-3xl">
            <video
              ref={filmRef}
              muted
              loop
              playsInline
              preload="none"
              poster={CAMPAIGN_ASSETS.video.poster}
              role="button"
              tabIndex={0}
              aria-label={playing ? "Tạm dừng phim" : "Phát phim"}
              aria-describedby="campaign-film-instructions"
              aria-keyshortcuts="Enter Space M"
              onClick={togglePlay}
              onKeyDown={handleFilmKeyDown}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              className="h-[300px] w-full cursor-pointer object-cover focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C9C5BD] sm:h-[420px] lg:h-[480px]"
            >
              <source src={CAMPAIGN_ASSETS.video.src} type="video/mp4" />
            </video>
            <p id="campaign-film-instructions" className="sr-only">
              Nhấn Enter hoặc Space để phát hoặc tạm dừng phim. Nhấn M để bật hoặc tắt tiếng.
            </p>
            <span className="sr-only" aria-live="polite">
              {muted ? "Đang tắt tiếng phim." : "Đang bật tiếng phim."}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
