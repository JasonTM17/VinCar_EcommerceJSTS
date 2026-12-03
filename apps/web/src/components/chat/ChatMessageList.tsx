import Link from "next/link";
import { ArrowUpRight, BookOpen, PhoneCall } from "lucide-react";
import { FormattedAnswer } from "@/components/common/FormattedAnswer";
import { getDisplayVehicleName } from "@/lib/car-assets";
import type { ChatAction, ChatCitation, ChatMessageView, ChatVehicle } from "./chat-types";
import { formatVnd } from "./chat-types";

function ActionLink({ action }: { action: ChatAction }) {
  const className =
    action.type === "primary"
      ? "rounded-full bg-[#0066CC] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0055B3] inline-flex items-center gap-1"
      : "rounded-full border border-slate-300 px-3.5 py-2 text-xs font-semibold text-[#0066CC] hover:border-[#0066CC] inline-flex items-center gap-1";
  const content = (
    <>
      <span>{action.label}</span>
      {action.type === "external" && <PhoneCall className="w-3.5 h-3.5" />}
    </>
  );
  if (action.href.startsWith("/")) {
    return (
      <Link href={action.href} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <a href={action.href} className={className}>
      {content}
    </a>
  );
}

function CitationChip({ citation, index }: { citation: ChatCitation; index: number }) {
  const className =
    "inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-[#0066CC] hover:text-[#0066CC]";
  const content = (
    <>
      <span className="shrink-0 tabular-nums">[{index}]</span>
      <BookOpen className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{citation.title}</span>
    </>
  );
  if (citation.href && citation.href.startsWith("/")) {
    return (
      <Link
        role="listitem"
        href={citation.href}
        className={`${className} transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]`}
      >
        {content}
      </Link>
    );
  }
  return (
    <span role="listitem" className={className}>
      {content}
    </span>
  );
}

function VehicleCard({ vehicle }: { vehicle: ChatVehicle }) {
  return (
    <Link
      href={vehicle.href}
      className="block rounded-2xl border border-slate-200 bg-white p-3 transition-colors hover:border-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-slate-950">{getDisplayVehicleName(vehicle.slug, vehicle.name)}</p>
          {(() => {
            const subtitle = [vehicle.category, vehicle.seats > 0 ? `${vehicle.seats} chỗ` : ""].filter(Boolean).join(" • ");
            return subtitle ? <p className="mt-0.5 text-[11px] font-medium text-slate-500">{subtitle}</p> : null;
          })()}
        </div>
        <ArrowUpRight className="w-4 h-4 text-slate-400" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl bg-slate-50 p-2">
          <span className="block text-[10px] font-bold uppercase text-slate-400">Giá từ</span>
          <strong className="text-slate-900">{formatVnd(vehicle.priceFromVnd)}</strong>
        </div>
        <div className="rounded-xl bg-slate-50 p-2">
          <span className="block text-[10px] font-bold uppercase text-slate-400">Tầm xa</span>
          <strong className="text-slate-900">
            {vehicle.rangeUpToKm ? `${vehicle.rangeUpToKm} km` : "Đang cập nhật"}
          </strong>
        </div>
      </div>
    </Link>
  );
}

export function ChatMessageList({ messages }: { messages: ChatMessageView[] }) {
  return (
    <>
      {messages.map((message) => {
        const isUser = message.role === "USER";
        return (
          <article key={message.id} className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[88%] ${isUser ? "items-end" : "items-start"}`}>
              <div
                className={`whitespace-pre-line rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                  isUser
                    ? "rounded-br-md bg-[#0066CC] text-white"
                    : "rounded-bl-md border border-slate-200 bg-white text-slate-800"
                } ${message.pending ? "opacity-70" : ""}`}
              >
                {isUser ? message.content : <FormattedAnswer text={message.content} />}
                {message.pending && <span className="ml-2 inline-flex animate-pulse">…</span>}
              </div>

              {!isUser && message.vehicles && message.vehicles.length > 0 && (
                <div className="mt-2 grid gap-2">
                  {message.vehicles.map((vehicle, index) => (
                    <VehicleCard key={`${index}-${vehicle.id}`} vehicle={vehicle} />
                  ))}
                </div>
              )}

              {!isUser && message.actions && message.actions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {message.actions.map((action) => (
                    <ActionLink key={`${message.id}-${action.href}-${action.label}`} action={action} />
                  ))}
                </div>
              )}

              {!isUser && message.citations && message.citations.length > 0 && (
                <div role="list" aria-label="Nguồn tham chiếu" className="mt-2 flex flex-wrap gap-1.5">
                  <p className="w-full text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Nguồn đã công bố</p>
                  {message.citations.map((citation, index) => (
                    <CitationChip
                      key={`${message.id}-${citation.sourceType}-${citation.sourceKey}`}
                      citation={citation}
                      index={index + 1}
                    />
                  ))}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </>
  );
}
