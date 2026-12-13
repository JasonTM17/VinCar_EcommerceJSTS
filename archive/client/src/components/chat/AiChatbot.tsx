import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ExternalLink,
  MapPin,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { chatApi } from '../../services/apiClient';
import { ChatMessage, ChatStatus } from '../../types/api';

interface PageInquiryPayload {
  nonce: number;
  carName: string;
  slug: string;
  colorName: string;
  price: string;
  rangeKm: number;
  hp: number;
}

interface AiChatbotProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenTestDrive?: (modelId?: string) => void;
  activeVehicleSlug?: string;
  pageInquiry?: PageInquiryPayload | null;
}

const INITIAL_WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome-msg',
  role: 'assistant',
  content: `Xin chào! Tôi là Lạc Việt EV Genius — Trợ lý tư vấn ô tô thuần điện của LẠC VIỆT EV.

Tôi có thể hỗ trợ quý khách:
• Tư vấn 6 dòng ô tô điện: LV-Sport GT, LV-Urban C5, LV-Mini M4, LV-5 SUV, LV-7 MPV, LV-Cargo V9
• Định mức theo sức chở & thực tải: Từ 2–7 hành khách, tải trọng 220–900 kg
• Giá lăn bánh & Ưu đãi: Miễn 100% lệ phí trước bạ, hỗ trợ trả góp
• Pin & Trạm sạc VIETCHARGE: Chính sách thuê pin, sạc nhanh 22 phút
• Dịch vụ: Đặt lịch lái thử miễn phí & tìm cửa hàng gần nhất

Quý khách đang quan tâm đến dòng xe hoặc thông tin nào?`,
  source: 'mock',
  suggestedQuestions: [
    'Lạc Việt LV-Sport GT giá và thông số như thế nào?',
    'So sánh LV-Urban C5 và LV-5 SUV',
    'Chính sách thuê pin hay mua pin lợi hơn?',
    'Tìm trạm sạc VIETCHARGE & Showroom gần nhất',
  ],
  timestamp: new Date().toISOString(),
};

const DEFAULT_SUGGESTIONS = [
  'Tư vấn xe LV-Urban C5 đi phố',
  'Giá lăn bánh LV-Mini M4',
  'Xem xe 7 chỗ LV-7 MPV',
  'Đăng ký lái thử xe miễn phí',
];

export const AiChatbot: React.FC<AiChatbotProps> = ({
  isOpen,
  onClose,
  onOpenTestDrive,
  activeVehicleSlug,
  pageInquiry,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = sessionStorage.getItem('vf_chat_history');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every((m) => m && typeof m === 'object' && typeof m.content === 'string')
        ) {
          return parsed;
        }
      }
    } catch {
      // fallback to initial
    }
    return [INITIAL_WELCOME_MESSAGE];
  });

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);
  const [chatStatus, setChatStatus] = useState<ChatStatus | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const handledInquiryNonceRef = useRef<number | null>(null);
  const navigate = useNavigate();

  const activeSuggestions = React.useMemo(() => {
    if (!activeVehicleSlug) return DEFAULT_SUGGESTIONS;
    const slug = activeVehicleSlug.toLowerCase();
    if (slug.includes('ec-van')) {
      return [
        'Tải trọng & thể tích thùng EC Van',
        'Tầm di chuyển & sạc pin EC Van',
        'Chính sách thuê pin vs mua pin',
        'Đăng ký lái thử xe miễn phí',
      ];
    }
    if (slug.includes('lux-sedan')) {
      return [
        'Thiết kế Pininfarina & hiệu năng',
        'Tầm di chuyển 520 km của Lux Sedan',
        'Chính sách thuê pin vs mua pin',
        'Đăng ký lái thử xe miễn phí',
      ];
    }
    if (slug.includes('limo-7')) {
      return [
        'Khoang thương gia 7 chỗ Limo 7',
        'Thời gian sạc nhanh Limo 7 MPV',
        'Chính sách bảo hành 10 năm',
        'Đăng ký lái thử xe miễn phí',
      ];
    }
    if (slug.includes('vf-3') || slug.includes('vf3')) {
      return [
        'VF 3 giá lăn bánh bao nhiêu?',
        'Tầm di chuyển VF 3 trong phố',
        'Chính sách thuê pin VF 3',
        'Đăng ký lái thử xe miễn phí',
      ];
    }
    if (slug.includes('vf-7') || slug.includes('vf7')) {
      return [
        'Hiệu năng động cơ AWD VF 7 Plus',
        'Gói hỗ trợ lái nâng cao ADAS',
        'Chính sách thuê pin vs mua pin',
        'Đăng ký lái thử xe miễn phí',
      ];
    }
    return DEFAULT_SUGGESTIONS;
  }, [activeVehicleSlug]);

  // Lưu lịch sử vào sessionStorage để duy trì phiên làm việc
  useEffect(() => {
    try {
      sessionStorage.setItem('vf_chat_history', JSON.stringify(messages));
    } catch {
      // ignore
    }
  }, [messages]);

  // Cuộn xuống tin nhắn mới nhất
  const scrollToBottom = (smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom(false);
      setTimeout(() => inputRef.current?.focus(), 200);
      chatApi.getStatus().then(setChatStatus).catch(() => null);
    }
  }, [isOpen]);

  useEffect(() => {
    scrollToBottom(true);
  }, [messages, isLoading]);

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || isLoading) return;

    setErrorMessage(null);
    setLastFailedMessage(null);
    setInput('');

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    setIsLoading(true);

    try {
      const response = await chatApi.sendMessage(
        text,
        newMessages,
        activeVehicleSlug,
      );

      const botMessage: ChatMessage = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        content: response.reply,
        source: response.source,
        suggestedQuestions: response.suggestedQuestions,
        timestamp: response.timestamp,
      };

      setMessages((prev) => [...prev, botMessage]);
    } catch (err: any) {
      if (pageInquiry && text.includes(pageInquiry.carName)) {
        const offlineAdvisorReply: ChatMessage = {
          id: `bot-${Date.now()}`,
          role: 'assistant',
          content: `Chào anh/chị! Tư vấn viên Lạc Việt EV đã ghi nhận yêu cầu về **${pageInquiry.carName}** màu **${pageInquiry.colorName}** (${pageInquiry.price}).

• Tầm hoạt động tới **${pageInquiry.rangeKm} km**, công suất **${pageInquiry.hp} HP**
• Ưu đãi hiện tại: Miễn **100% lệ phí trước bạ**, trả góp từ 7,9%/năm & sạc nhanh tại hơn 150.000 cổng VIETCHARGE
• Xe màu **${pageInquiry.colorName}** hiện có sẵn lịch lái thử miễn phí tại Showroom gần anh/chị. Anh/chị nhấn **Đặt lịch lái thử ngay** bên dưới hoặc gọi **1900 26 02 88** để giữ suất nhé!`,
          source: 'mock',
          suggestedQuestions: [
            `Tính chi phí lăn bánh ${pageInquiry.carName}`,
            `Đặt lịch lái thử ${pageInquiry.carName} cuối tuần này`,
          ],
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, offlineAdvisorReply]);
      } else {
        const errText =
          err?.response?.data?.message ||
          'Không thể kết nối đến máy chủ AI Consultant. Vui lòng kiểm tra kết nối mạng và thử lại.';
        setErrorMessage(errText);
        setLastFailedMessage(text);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !pageInquiry || handledInquiryNonceRef.current === pageInquiry.nonce) return;
    handledInquiryNonceRef.current = pageInquiry.nonce;
    const prompt = `Tôi muốn nhắn tin tư vấn mẫu ${pageInquiry.carName} màu ${pageInquiry.colorName} (${pageInquiry.price}) và đặt lịch lái thử.`;
    void handleSendMessage(prompt);
  }, [isOpen, pageInquiry]);

  const handleRetry = () => {
    if (lastFailedMessage) {
      handleSendMessage(lastFailedMessage);
    }
  };

  const handleClearHistory = () => {
    setMessages([INITIAL_WELCOME_MESSAGE]);
    setErrorMessage(null);
    setLastFailedMessage(null);
    try {
      sessionStorage.removeItem('vf_chat_history');
    } catch {
      // ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Render text with bold formatting and lists cleanly
  const renderFormattedText = (text: string) => {
    const lines = text.split('\n');
    return (
      <div className="space-y-1.5 leading-relaxed text-[13px]">
        {lines.map((line, idx) => {
          if (!line.trim()) return <div key={idx} className="h-1.5" />;

          // Parse markdown-like **bold**
          const parts = line.split(/(\*\*.*?\*\*)/g);
          const renderedLine = parts.map((part, pIdx) => {
            if (part.startsWith('**') && part.endsWith('**')) {
              return (
                <strong key={pIdx} className="font-semibold text-white">
                  {part.slice(2, -2)}
                </strong>
              );
            }
            return part;
          });

          if (line.trim().startsWith('•') || line.trim().startsWith('-')) {
            return (
              <div key={idx} className="flex items-start space-x-2 pl-1">
                <span className="text-blue-400 font-bold">•</span>
                <span className="flex-1">{renderedLine}</span>
              </div>
            );
          }

          return <p key={idx}>{renderedLine}</p>;
        })}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.95 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="fixed bottom-3 right-3 left-3 sm:left-auto sm:bottom-6 sm:right-6 z-50 sm:w-[440px] h-[640px] max-h-[88vh] bg-[#0c0e12] border border-white/15 rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-slate-200 backdrop-blur-xl"
        >
          {/* HEADER */}
          <div className="px-5 py-4 bg-gradient-to-r from-black via-[#111622] to-black border-b border-white/10 flex items-center justify-between select-none shrink-0">
            <div className="flex items-center space-x-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-900 flex items-center justify-center shadow-lg border border-white/20">
                  <img src="/assets/cars/lacviet-logo.jpg" alt="LV" className="w-full h-full object-cover rounded-full" />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-black" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="font-semibold text-sm tracking-wide text-white">
                    Lạc Việt EV Genius
                  </span>
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/20 text-blue-300 border border-blue-500/30">
                    <Sparkles className="w-2.5 h-2.5 mr-1" />
                    AI
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 flex items-center space-x-1.5">
                  <span>Trực tuyến 24/7</span>
                  <span>•</span>
                  <span>{chatStatus?.provider === 'openai' ? 'OpenAI ChatGPT' : 'Chuyên gia xe điện'}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-1 text-slate-400">
              <button
                onClick={handleClearHistory}
                className="p-2 hover:text-white hover:bg-white/10 rounded-xl transition"
                title="Làm mới cuộc trò chuyện"
                aria-label="Làm mới cuộc trò chuyện"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={onClose}
                className="p-2 hover:text-white hover:bg-white/10 rounded-xl transition"
                title="Thu nhỏ"
                aria-label="Thu nhỏ cửa sổ chat"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
              <button
                onClick={onClose}
                className="p-2 hover:text-white hover:bg-white/10 rounded-xl transition"
                title="Đóng"
                aria-label="Đóng cửa sổ chat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* QUICK PROMPT CHIPS */}
          <div className="px-4 py-2 bg-black/40 border-b border-white/5 flex items-center space-x-2 overflow-x-auto no-scrollbar shrink-0">
            <span className="text-[11px] text-slate-400 shrink-0 flex items-center">
              <Sparkles className="w-3 h-3 mr-1 text-blue-400" />
              Gợi ý:
            </span>
            {activeSuggestions.map((suggestion, idx) => (
              <button
                key={idx}
                onClick={() => handleSendMessage(suggestion)}
                className="shrink-0 text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white border border-white/10 transition"
              >
                {suggestion}
              </button>
            ))}
          </div>

          {/* MESSAGE FEED */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((msg, index) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id || index}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-end space-x-2 max-w-[88%]">
                    {!isUser && (
                      <div className="w-7 h-7 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center shrink-0 mb-1">
                        <svg viewBox="0 0 100 100" className="w-3.5 h-3.5 text-blue-300 fill-current">
                          <path d="M50 86 L18 18 L34 18 L50 58 L66 18 L82 18 Z" />
                        </svg>
                      </div>
                    )}

                    <div
                      className={`p-3.5 rounded-2xl ${
                        isUser
                          ? 'bg-[#0066CC] text-white rounded-br-sm shadow-md'
                          : 'bg-[#161a22] text-slate-200 border border-white/10 rounded-bl-sm shadow-lg'
                      }`}
                    >
                      {renderFormattedText(msg.content)}

                      {/* QUICK ACTION BUTTONS IN BOT MESSAGES */}
                      {!isUser && (
                        <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap gap-2">
                          {onOpenTestDrive && (
                            <button
                              onClick={() => {
                                onOpenTestDrive();
                              }}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/40 text-blue-300 text-[11px] font-medium border border-blue-500/30 transition"
                            >
                              <Calendar className="w-3 h-3" />
                              <span>Đặt lịch lái thử</span>
                            </button>
                          )}

                          <button
                            onClick={() => {
                              navigate('/locations');
                              onClose();
                            }}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 text-[11px] font-medium border border-white/10 transition"
                          >
                            <MapPin className="w-3 h-3 text-emerald-400" />
                            <span>Tìm trạm sạc VIETCHARGE</span>
                          </button>

                          <a
                            href="/#lineup"
                            onClick={onClose}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-slate-300 text-[11px] font-medium border border-white/10 transition"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Bảng giá & Đặt cọc</span>
                          </a>
                        </div>
                      )}

                      {/* SUGGESTED QUESTIONS FROM AI */}
                      {!isUser && msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                        <div className="mt-3 pt-2 space-y-1.5">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-medium">
                            Câu hỏi gợi ý:
                          </div>
                          <div className="flex flex-col space-y-1">
                            {msg.suggestedQuestions.map((q, qIdx) => (
                              <button
                                key={qIdx}
                                onClick={() => handleSendMessage(q)}
                                className="text-left text-[11px] text-blue-300 hover:text-white bg-blue-950/40 hover:bg-blue-900/50 px-2.5 py-1 rounded-md border border-blue-800/40 transition"
                              >
                                → {q}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <span className="text-[10px] text-slate-400 mt-1 px-1">
                    {msg.timestamp
                      ? new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </span>
                </div>
              );
            })}

            {/* LOADING STATE - TYPING INDICATOR */}
            {isLoading && (
              <div className="flex items-end space-x-2">
                <div className="w-7 h-7 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center shrink-0 mb-1">
                  <Sparkles className="w-3.5 h-3.5 text-blue-300" />
                </div>
                <div className="p-3.5 rounded-2xl bg-[#161a22] border border-white/10 rounded-bl-sm flex items-center space-x-2 text-slate-300 text-xs">
                  <div className="flex space-x-1">
                    <span className="w-2 h-2 rounded-full bg-blue-400 animate-bounce [animation-delay:-0.3s]" />
                    <span className="w-2 h-2 rounded-full bg-blue-400 animate-bounce [animation-delay:-0.15s]" />
                    <span className="w-2 h-2 rounded-full bg-blue-400 animate-bounce" />
                  </div>
                  <span className="text-slate-400 text-[11px]">Lạc Việt AI đang soạn câu trả lời...</span>
                </div>
              </div>
            )}

            {/* ERROR STATE */}
            {errorMessage && (
              <div className="p-3.5 rounded-2xl bg-red-950/40 border border-red-500/30 text-red-200 text-xs flex items-start justify-between space-x-3">
                <div className="flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-red-300">Không thể gửi yêu cầu</div>
                    <div className="text-[11px] text-red-200/80 mt-0.5">{errorMessage}</div>
                  </div>
                </div>
                {lastFailedMessage && (
                  <button
                    onClick={handleRetry}
                    className="shrink-0 px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white text-[11px] font-medium rounded-lg transition"
                  >
                    Thử lại
                  </button>
                )}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* INPUT FORM */}
          <div className="p-3 bg-black/60 border-t border-white/10 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-end space-x-2 bg-[#161a22] border border-white/15 focus-within:border-blue-500 rounded-2xl p-2 transition"
            >
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Hỏi về ô tô điện Lạc Việt EV, pin, giá bán, trạm sạc..."
                rows={1}
                disabled={isLoading}
                className="flex-1 bg-transparent text-white text-xs placeholder-slate-400 resize-none outline-none px-2 py-1 max-h-24 min-h-[28px]"
              />

              <button
                type="submit"
                disabled={!input.trim() || isLoading}
                className="w-8 h-8 rounded-xl bg-[#0066CC] hover:bg-blue-600 disabled:opacity-40 disabled:hover:bg-[#0066CC] flex items-center justify-center text-white shrink-0 transition"
                aria-label="Gửi tin nhắn"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            <div className="mt-1.5 px-2 text-[10px] text-slate-400 text-center flex items-center justify-center space-x-1">
              <span>Trợ lý AI Lạc Việt EV cung cấp thông tin tư vấn tham khảo. Nhấn Enter để gửi.</span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
