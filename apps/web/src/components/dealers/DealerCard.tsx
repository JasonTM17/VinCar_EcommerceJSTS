import Link from "next/link";
import { Clock, MapPin, Phone, Zap } from "lucide-react";
import { type Dealer } from "@/types";

interface DealerCardProps {
  dealer: Dealer;
}

export function DealerCard({ dealer }: DealerCardProps) {
  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:border-[#0066CC]/50 hover:shadow-lg transition-all flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2 mb-2">
          <h2 className="font-display text-xl font-medium text-slate-950 leading-snug">{dealer.name}</h2>
          <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-[#0066CC] font-semibold text-[10px] shrink-0 border border-blue-100 uppercase">
            {dealer.city}
          </span>
        </div>

        <p className="text-xs text-slate-600 mb-4 leading-relaxed flex items-start gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-[#0066CC] shrink-0 mt-0.5" />
          <span>{dealer.address}</span>
        </p>

        <div className="space-y-1.5 text-xs text-slate-600 mb-6 bg-[#FAFAFA] p-3.5 rounded-2xl border border-slate-100">
          <div className="flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Hotline: <strong>{dealer.phone}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Giờ mở cửa: 08:00 — 21:00 (Tất cả các ngày)</span>
          </div>
          <div className="flex items-center gap-2 pt-1.5 border-t border-slate-200/70 text-[11px] text-[#0066CC] font-semibold">
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>Có trạm sạc siêu nhanh VIETCHARGE</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs">
        <Link
          href={`/test-drive?dealerId=${dealer.id}`}
          className="bg-slate-950 hover:bg-[#0066CC] text-white font-semibold py-2.5 rounded-full text-center transition-colors shadow-sm"
        >
          Lái thử tại đây
        </Link>
        <Link
          href={`/vr/${dealer.id}`}
          className="border border-[#0066CC]/40 text-[#0066CC] hover:bg-blue-50 font-semibold py-2.5 rounded-full text-center transition-colors"
        >
          Showroom ảo
        </Link>
        <a
          href={`tel:${dealer.phone.replace(/\s+/g, "")}`}
          className="border border-slate-300 hover:border-slate-950 text-slate-700 font-semibold py-2.5 rounded-full text-center transition-colors"
        >
          Gọi tư vấn
        </a>
      </div>
    </div>
  );
}
