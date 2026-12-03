import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  FileSearch,
  MapPin,
  Sparkles,
  X,
} from 'lucide-react';

const AiChatbot = lazy(() =>
  import('../chat/AiChatbot').then((m) => ({ default: m.AiChatbot })),
);

export interface PageInquiryPayload {
  nonce: number;
  carName: string;
  slug: string;
  colorName: string;
  price: string;
  rangeKm: number;
  hp: number;
}

interface SupportConciergeProps {
  onOpenTestDrive: (modelId?: string) => void;
  onOpenChat?: () => void;
  isChatOpen?: boolean;
  activeVehicleSlug?: string;
}

export const SupportConcierge: React.FC<SupportConciergeProps> = ({
  onOpenTestDrive,
  onOpenChat,
  isChatOpen = false,
  activeVehicleSlug,
}) => {
  const [dismissed, setDismissed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [internalChatOpen, setInternalChatOpen] = useState(false);
  const [pageInquiry, setPageInquiry] = useState<PageInquiryPayload | null>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    const onOpenPageChat = (ev: Event) => {
      const detail = (ev as CustomEvent<Omit<PageInquiryPayload, 'nonce'>>).detail;
      if (!detail?.carName) return;
      setDismissed(false);
      setMenuOpen(false);
      setInternalChatOpen(true);
      setPageInquiry({ ...detail, nonce: Date.now() });
    };
    window.addEventListener('lacviet:open-page-chat', onOpenPageChat);
    return () => window.removeEventListener('lacviet:open-page-chat', onOpenPageChat);
  }, []);

  if (pathname.startsWith('/vehicles/')) {
    return null;
  }

  const chatOpen = onOpenChat !== undefined ? isChatOpen : internalChatOpen;

  const handleOpenChat = () => {
    setMenuOpen(false);
    if (onOpenChat) {
      onOpenChat();
    } else {
      setInternalChatOpen(true);
    }
  };

  const handleCloseChat = () => {
    setInternalChatOpen(false);
  };

  if (dismissed && !chatOpen) {
    return (
      <button
        onClick={handleOpenChat}
        className="fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full bg-slate-950 border border-slate-300 shadow-2xl flex items-center justify-center hover:scale-105 transition group"
        title="Trợ lý AI Lạc Việt EV"
        aria-label="Mở Trợ lý AI Lạc Việt EV"
      >
        <Sparkles className="w-5 h-5 text-blue-400 group-hover:scale-110 transition" />
        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-black" />
      </button>
    );
  }

  return (
    <>
      <div className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 flex flex-col items-end">
        <AnimatePresence>
          {menuOpen && !chatOpen && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.95 }}
              className="mb-3 w-80 bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            >
              <div className="bg-slate-950 text-white px-4 py-3 flex items-center justify-between">
                <div className="text-xs font-medium tracking-wide flex items-center space-x-2">
                  <div className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span>Lạc Việt Concierge 24/7</span>
                </div>
                <button
                  onClick={() => setMenuOpen(false)}
                  className="text-slate-400 hover:text-white"
                  aria-label="Đóng bảng chọn"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2 space-y-1 text-xs">
                {/* AI CONSULTANT HIGHLIGHT BUTTON */}
                <button
                  onClick={handleOpenChat}
                  className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50 hover:from-blue-100 hover:to-indigo-100 text-left transition border border-blue-200/60"
                >
                  <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0 shadow-sm">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <div className="font-semibold text-blue-950 flex items-center justify-between">
                      <span>Trợ lý AI Lạc Việt</span>
                      <span className="text-[10px] font-bold uppercase tracking-wider bg-blue-600 text-white px-1.5 py-0.2 rounded-full">
                        AI 24/7
                      </span>
                    </div>
                    <div className="text-blue-800/80 text-[11px]">
                      Tư vấn xe điện, pin, giá bán & trạm sạc
                    </div>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenTestDrive();
                  }}
                  className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 text-left transition"
                >
                  <Calendar className="w-4 h-4 text-[#0066CC]" />
                  <div>
                    <div className="font-semibold">Đặt lịch lái thử</div>
                    <div className="text-slate-500">Trải nghiệm miễn phí tại Showroom</div>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/locations');
                  }}
                  className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 text-left transition"
                >
                  <MapPin className="w-4 h-4 text-[#0066CC]" />
                  <div>
                    <div className="font-semibold">Showroom & Trạm sạc gần nhất</div>
                    <div className="text-slate-500">Định vị GPS toàn quốc</div>
                  </div>
                </button>

                <button
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/track-order');
                  }}
                  className="w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 text-left transition"
                >
                  <FileSearch className="w-4 h-4 text-[#0066CC]" />
                  <div>
                    <div className="font-semibold">Tra cứu đơn đặt cọc</div>
                    <div className="text-slate-500">Kiểm tra tiến độ đơn VF-YYYYMMDD</div>
                  </div>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Compact Pill Bubble that auto-condenses to circular FAB on compact/zoomed viewports */}
        {!chatOpen && (
          <div className="flex items-center bg-white/95 backdrop-blur-md text-slate-900 rounded-full shadow-[0_12px_36px_rgba(0,0,0,0.35)] border border-slate-200/90 p-1 lg:pl-2.5 lg:pr-1.5 lg:py-1.5 lg:gap-2.5 [@media(max-height:580px)]:p-1 [@media(max-height:580px)]:gap-0">
            <button
              onClick={() => setDismissed(true)}
              className="hidden lg:flex [@media(max-height:580px)]:hidden w-6 h-6 rounded-full hover:bg-slate-100 items-center justify-center text-slate-500 transition"
              aria-label="Ẩn hộp hỗ trợ"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setMenuOpen((prev) => !prev)}
              className="hidden lg:block [@media(max-height:580px)]:hidden text-left pr-0.5"
            >
              <div className="text-[12px] font-semibold leading-tight text-slate-900 flex items-center space-x-1.5">
                <span>Trợ lý AI Lạc Việt</span>
                <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
              </div>
              <div className="hidden 2xl:block text-[10.5px] text-slate-500 leading-tight mt-0.5">
                Tư vấn xe điện & đặt hẹn 24/7
              </div>
            </button>

            <button
              onClick={handleOpenChat}
              className="relative w-10 h-10 rounded-full bg-black border-2 border-slate-200 overflow-hidden flex items-center justify-center shrink-0 hover:scale-105 transition"
              aria-label="Mở Trợ lý AI Lạc Việt"
              title="Mở Trợ lý AI Lạc Việt"
            >
              <img
                src="/assets/cars/lacviet-logo.webp"
                alt="LV"
                width={40}
                height={40}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover"
              />
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
            </button>
          </div>
        )}
      </div>

      {/* Render standalone AiChatbot only when opened to keep initial bundle light */}
      {!onOpenChat && internalChatOpen && (
        <Suspense fallback={null}>
          <AiChatbot
            isOpen={internalChatOpen}
            onClose={handleCloseChat}
            onOpenTestDrive={(slug) => onOpenTestDrive(slug || pageInquiry?.slug)}
            activeVehicleSlug={pageInquiry?.slug || activeVehicleSlug}
            pageInquiry={pageInquiry}
          />
        </Suspense>
      )}
    </>
  );
};
