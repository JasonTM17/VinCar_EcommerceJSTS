import Link from "next/link";
import type { ChatAction, ChatMessageView, ChatVehicle } from "./chat-types";
import { formatVnd } from "./chat-types";

function ActionLink({ action }: { action: ChatAction }) {
  const className = action.type === "primary"
    ? "rounded-lg bg-[#003F87] px-3 py-2 text-xs font-bold text-white hover:bg-[#002D62]"
    : "rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-[#003F87] hover:border-[#003F87]";
  const content = (
    <>
      {action.label}
      {action.type === "external" && <span className="material-symbols-outlined ml-1 text-sm align-middle">call</span>}
    </>
  );
  if (action.href.startsWith("/")) {
    return <Link href={action.href} className={className}>{content}</Link>;
  }
  return <a href={action.href} className={className}>{content}</a>;
}

function VehicleCard({ vehicle }: { vehicle: ChatVehicle }) {
  return (
    <Link
      href={vehicle.href}
      className="block rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-[#003F87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#003F87]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-extrabold text-[#003F87]">{vehicle.name}</p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500">{vehicle.category} • {vehicle.seats} chỗ</p>
        </div>
        <span className="material-symbols-outlined text-slate-400">arrow_outward</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-slate-50 p-2">
          <span className="block text-[10px] font-bold uppercase text-slate-400">Giá từ</span>
          <strong className="text-slate-900">{formatVnd(vehicle.priceFromVnd)}</strong>
        </div>
        <div className="rounded-lg bg-slate-50 p-2">
          <span className="block text-[10px] font-bold uppercase text-slate-400">Tầm xa</span>
          <strong className="text-slate-900">{vehicle.rangeUpToKm ? `${vehicle.rangeUpToKm} km` : "Đang cập nhật"}</strong>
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
                    ? "rounded-br-md bg-[#003F87] text-white"
                    : "rounded-bl-md border border-slate-200 bg-white text-slate-800"
                } ${message.pending ? "opacity-70" : ""}`}
              >
                {message.content}
                {message.pending && <span className="ml-2 inline-flex animate-pulse">…</span>}
              </div>

              {!isUser && message.vehicles && message.vehicles.length > 0 && (
                <div className="mt-2 grid gap-2">
                  {message.vehicles.map((vehicle) => <VehicleCard key={vehicle.id} vehicle={vehicle} />)}
                </div>
              )}

              {!isUser && message.actions && message.actions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {message.actions.map((action) => <ActionLink key={`${message.id}-${action.href}-${action.label}`} action={action} />)}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </>
  );
}
