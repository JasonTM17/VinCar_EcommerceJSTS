import React, { useEffect, useRef, useState } from 'react';
import { Calculator, Calendar, Send, Sparkles, Tag, Zap } from 'lucide-react';
import { chatApi, formatVnd } from '../../services/apiClient';
import { ChatMessage, VehicleModel, VehicleVariant } from '../../types/api';

interface VehicleAiPanelProps {
  vehicle: VehicleModel;
  selectedVariant: VehicleVariant;
  onOpenTestDrive: () => void;
  onOpenDeposit: () => void;
}

function buildLocalFallbackReply(
  query: string,
  vehicle: VehicleModel,
  variant: VehicleVariant,
): string {
  const q = query.toLowerCase();
  const basePrice = formatVnd(variant.price);
  if (q.includes('lái thử')) {
    return `Bạn có thể lái thử ${vehicle.name} miễn phí tại Showroom Lạc Việt gần nhất. Tôi có thể mở ngay lịch hẹn cho bạn hoặc bạn chọn ngày giờ ở thẻ bên dưới.`;
  }
  if (q.includes('trả góp') || q.includes('góp')) {
    const loan = Number(variant.price) * 0.7;
    const r = 0.075 / 12;
    const monthly = Math.round((loan * r * Math.pow(1 + r, 60)) / (Math.pow(1 + r, 60) - 1));
    return `Với ${variant.name} (${basePrice}), trả trước 30% và vay 5 năm (7,5%/năm), mức góp ước tính chỉ từ ${formatVnd(monthly)}/tháng. Lệ phí trước bạ được miễn 100%.`;
  }
  if (q.includes('sạc') || q.includes('pin')) {
    return `${vehicle.name} đi được ${variant.rangePerCharge} km mỗi lần sạc và hỗ trợ sạc nhanh DC 10–80% trong ~22 phút tại hơn 150.000 cổng sạc VIETCHARGE toàn quốc.`;
  }
  if (q.includes('giá') || q.includes('phiên bản')) {
    return `${vehicle.name} đang có giá từ ${formatVnd(vehicle.basePrice)}. Phiên bản bạn đang chọn (${variant.name}) có giá ${basePrice} và được miễn 100% lệ phí trước bạ.`;
  }
  return `${vehicle.name} (${variant.name}) đạt tầm di chuyển ${variant.rangePerCharge} km, công suất ${variant.powerHp || 280} HP và giá ${basePrice}. Bạn muốn xem bảng tính trả góp hay đặt lịch lái thử?`;
}

export const VehicleAiPanel: React.FC<VehicleAiPanelProps> = ({
  vehicle,
  selectedVariant,
  onOpenTestDrive,
  onOpenDeposit,
}) => {
  const shortName = vehicle.name.replace(/^Lạc Việt\s*/i, '');
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      role: 'assistant',
      content: `Xin chào! Tôi là Trợ lý AI Lạc Việt. Bạn cần tư vấn về giá lăn bánh, trả góp hay đặt lịch lái thử ${shortName}?`,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const feedRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages([
      {
        role: 'assistant',
        content: `Xin chào! Tôi là Trợ lý AI Lạc Việt. Bạn cần tư vấn về giá lăn bánh, trả góp hay đặt lịch lái thử ${shortName}?`,
      },
    ]);
  }, [vehicle.slug, shortName]);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const askAi = async (text: string, triggerTestDriveAfter = false) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = { role: 'user', content: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const res = await chatApi.sendMessage(trimmed, nextHistory, vehicle.slug);
      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply }]);
    } catch {
      const fallback = buildLocalFallbackReply(trimmed, vehicle, selectedVariant);
      setMessages((prev) => [...prev, { role: 'assistant', content: fallback }]);
    } finally {
      setLoading(false);
      if (triggerTestDriveAfter) {
        onOpenTestDrive();
      }
    }
  };

  const quickActions = [
    {
      label: 'Đặt lái thử',
      sub: 'Miễn phí 1:1',
      icon: Calendar,
      onClick: () => askAi(`Tôi muốn đặt lịch lái thử ${shortName}`, true),
    },
    {
      label: 'Tư vấn giá',
      sub: 'Ưu đãi & lăn bánh',
      icon: Tag,
      onClick: () => askAi(`Tư vấn giá bán và các phiên bản của ${shortName}`),
    },
    {
      label: 'Trả góp',
      sub: 'Lãi suất 7,5%/năm',
      icon: Calculator,
      onClick: () => askAi(`Tính giúp tôi phương án trả góp ${shortName}`),
    },
    {
      label: 'Trạm sạc',
      sub: '150.000+ cổng sạc',
      icon: Zap,
      onClick: () => askAi(`Thông tin pin và trạm sạc nhanh cho ${shortName}`),
    },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    askAi(input);
  };

  return (
    <aside
      aria-label="Trợ lý AI Lạc Việt"
      className="h-full bg-white/75 backdrop-blur-2xl border border-white/90 rounded-[26px] shadow-[0_16px_48px_rgba(0,0,0,0.06)] p-5 flex flex-col justify-between gap-4"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-black/[0.06]">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[10px] bg-[#0E9F6E]/10 border border-[#0E9F6E]/20 flex items-center justify-center text-[#0E9F6E]">
            <Sparkles className="w-4 h-4 stroke-[1.75]" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#1A1A1A] flex items-center gap-2 leading-tight">
              <span>Trợ lý AI Lạc Việt</span>
              <span className="w-2 h-2 rounded-full bg-[#0E9F6E]" />
            </div>
            <div className="text-[11px] text-[#6B6B6B]">Chuyên gia tư vấn {shortName}</div>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-[#0E9F6E]/10 text-[#0E9F6E] text-[10px] font-bold uppercase tracking-wider">
          AI 24/7
        </span>
      </div>

      {/* 4 Quick-Action Tiles */}
      <div className="grid grid-cols-2 gap-2.5">
        {quickActions.map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.label}
              type="button"
              onClick={tile.onClick}
              className="group rounded-[16px] bg-[#F5F5F5]/90 hover:bg-white border border-black/[0.06] hover:border-[#0E9F6E]/45 p-3 text-left transition flex items-center gap-2.5 cursor-pointer hover:shadow-sm"
            >
              <div className="w-8 h-8 rounded-[10px] bg-white border border-black/[0.05] text-[#0E9F6E] flex items-center justify-center shrink-0 group-hover:bg-[#0E9F6E] group-hover:text-white transition">
                <Icon className="w-4 h-4 stroke-[1.75]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#1A1A1A] truncate">{tile.label}</div>
                <div className="text-[10.5px] text-[#6B6B6B] truncate">{tile.sub}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Compact Live Conversation Feed */}
      <div
        ref={feedRef}
        className="flex-1 min-h-[105px] max-h-[155px] overflow-y-auto rounded-[18px] bg-[#F7F7F7]/85 border border-black/[0.05] p-3.5 space-y-2.5"
      >
        {messages.map((m, i) => (
          <div
            key={i}
            className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[90%] rounded-[14px] px-3.5 py-2.5 text-xs leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#1A1A1A] text-white'
                  : 'bg-white border border-black/[0.06] text-[#1A1A1A] shadow-xs'
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-white border border-black/[0.06] rounded-[14px] px-3.5 py-2.5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E] animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E] animate-bounce [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#0E9F6E] animate-bounce [animation-delay:300ms]" />
            </div>
          </div>
        )}
      </div>

      {/* Input + Green Send Button + Quick Deposit Link */}
      <div className="space-y-2">
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Hỏi tôi về ${shortName}...`}
            className="flex-1 min-w-0 h-11 px-3.5 rounded-[14px] bg-white border border-black/[0.08] focus:border-[#0E9F6E] focus:outline-none text-xs text-[#1A1A1A] placeholder-[#6B6B6B]"
          />
          <button
            type="submit"
            disabled={!input.trim() || loading}
            className="h-11 px-4 rounded-[12px] bg-[#0E9F6E] hover:bg-[#0B875D] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 shadow-sm"
          >
            <span>Gửi</span>
            <Send className="w-3.5 h-3.5 stroke-[1.8]" />
          </button>
        </form>
        <div className="flex items-center justify-between text-[11px] text-[#6B6B6B] px-1">
          <span>Phản hồi tức thì từ AI Lạc Việt</span>
          <button
            type="button"
            onClick={onOpenDeposit}
            className="font-semibold text-[#0E9F6E] hover:underline cursor-pointer"
          >
            Đặt cọc giữ xe →
          </button>
        </div>
      </div>
    </aside>
  );
};
