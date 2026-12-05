"use client";

import { apiFetch } from "@/lib/api";
import { LACVIET_INFO } from "@/lib/constants";
import { STORAGE_KEYS } from "@/lib/storage-keys";

/**
 * Fire-and-forget CLICKED funnel event for the Zalo handoff, attributed to the
 * acquisition campaign the visitor arrived with (stored by the Header) — the
 * same attribution model as the newsletter signup and the order conversion.
 * POST /marketing/track only accepts `{ campaignCode, type: "OPENED" | "CLICKED" }`
 * for a RUNNING campaign, so there is no free-form event name to send; with no
 * stored campaign there is nothing valid to report and the click goes untracked.
 * Errors (unknown or paused campaign → 400) are swallowed: attribution must
 * never break the handoff.
 */
export function trackZaloClick() {
  const campaignCode = window.localStorage.getItem(STORAGE_KEYS.utmCampaign)?.trim();
  if (!campaignCode) return;
  apiFetch<unknown>("/marketing/track", {
    method: "POST",
    body: JSON.stringify({ campaignCode, type: "CLICKED" }),
  }).catch(() => {});
}

/**
 * Inline approximation of the Zalo brand mark (blue disc, white speech balloon,
 * blue wordmark) so no external image dependency is needed. Decorative only —
 * the surrounding link/button always carries the accessible name.
 */
export function ZaloGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" className={className}>
      <circle cx="24" cy="24" r="24" fill="#0068FF" />
      <rect x="10" y="10" width="28" height="20" rx="7" fill="#FFFFFF" />
      <path d="M16 28.5 L13 38 L24.5 28.5 Z" fill="#FFFFFF" />
      <text
        x="24"
        y="20"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="9.5"
        fontWeight="700"
        fontFamily="system-ui, -apple-system, sans-serif"
        fill="#0068FF"
      >
        Zalo
      </text>
    </svg>
  );
}

const zaloLinkProps = {
  href: LACVIET_INFO.zaloOaUrl,
  target: "_blank",
  rel: "noopener noreferrer",
  onClick: trackZaloClick,
} as const;

/**
 * Secondary floating action stacked above the main chat FAB: smaller, centered
 * on the FAB's axis (right offset 1.25rem + half the size difference). Rendered
 * only while the chat panel is closed — the panel carries its own escalation
 * row, and the panel would overlap this position.
 */
export function ZaloFab() {
  return (
    <a
      {...zaloLinkProps}
      aria-label="Chat với tư vấn viên qua Zalo"
      className="fixed bottom-[5.5rem] right-[1.625rem] z-[70] flex h-11 w-11 items-center justify-center rounded-full bg-[#0068FF] text-white shadow-xl transition-transform hover:scale-105 motion-reduce:transform-none"
    >
      <ZaloGlyph className="h-7 w-7" />
    </a>
  );
}

/** Slim in-panel escalation row: the honest handoff from bot to a human salesperson. */
export function ZaloEscalationRow() {
  return (
    <div className="border-t border-slate-100 bg-white px-4 py-2">
      <a
        {...zaloLinkProps}
        className="group flex items-center justify-center gap-1.5 text-xs text-slate-500"
      >
        <ZaloGlyph className="h-4 w-4" />
        <span>Cần tư vấn viên thật?</span>
        <span className="font-semibold text-[#0068FF] group-hover:underline">Chat Zalo</span>
      </a>
    </div>
  );
}
