"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { useStorefront } from "@/components/storefront/storefront-context";
import {
  formatNotificationTimeVi,
  formatUnreadBadgeCount,
  type CustomerNotification,
  type CustomerNotificationListResponse,
} from "./notification-utils";

/** Recent rows per dropdown open; the full inbox lives on /me?tab=notifications. */
const BELL_PAGE_SIZE = 10;

type BellData = {
  items: CustomerNotification[];
  unreadCount: number;
};

/**
 * Deep links are server-generated internal paths (e.g. /me?tab=orders). Only
 * root-relative URLs are honoured as links — anything else renders as plain
 * text so a malformed row can never smuggle an external or scripted target.
 */
function isInternalHref(href: string | null | undefined): href is string {
  return typeof href === "string" && href.startsWith("/");
}

/**
 * Storefront header bell: unread badge from the server's cross-page
 * `unreadCount`, dropdown with the recent inbox page. Refresh strategy is
 * deliberately simple and honest — one fetch on mount plus a refetch every
 * time the dropdown opens; there is no websocket or polling invention.
 */
export function NotificationBell({ token }: { token: string | null }) {
  const { theme } = useStorefront();
  const dark = theme === "dark";
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<BellData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    setLoading(true);
    apiFetch<CustomerNotificationListResponse>(`/me/notifications?limit=${BELL_PAGE_SIZE}`, { token })
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        setData({
          items: rows,
          // The server count spans all pages; rows are only the first page, so
          // a client-side recount is just a degradation fallback, never the source.
          unreadCount:
            typeof res?.unreadCount === "number" ? res.unreadCount : rows.filter((n) => !n.readAt).length,
        });
        setErrorText("");
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorText(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloadKey]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function toggleOpen() {
    if (!open) setReloadKey((key) => key + 1);
    setOpen((current) => !current);
  }

  const markRead = useCallback(
    async (id: string) => {
      if (!token) return;
      try {
        const updated = await apiFetch<CustomerNotification>(`/me/notifications/${encodeURIComponent(id)}/read`, {
          method: "POST",
          token,
        });
        setData((current) => {
          if (!current) return current;
          const target = current.items.find((n) => n.id === id);
          if (!target || target.readAt) return current;
          return {
            items: current.items.map((n) =>
              n.id === id ? { ...n, readAt: updated.readAt ?? n.readAt ?? new Date().toISOString() } : n,
            ),
            unreadCount: Math.max(0, current.unreadCount - 1),
          };
        });
      } catch {
        // Non-critical: the row simply stays unread and the next open refetches server truth.
      }
    },
    [token],
  );

  if (!token) return null;

  /** Deep-link rows close the panel because navigation follows; a row without
   * a link only marks itself read and keeps the inbox open. */
  function handleRowClick(notification: CustomerNotification, closePanel: boolean) {
    if (closePanel) setOpen(false);
    if (!notification.readAt) void markRead(notification.id);
  }

  function retry() {
    setReloadKey((key) => key + 1);
  }

  const unreadCount = data?.unreadCount ?? 0;
  const badge = formatUnreadBadgeCount(unreadCount);
  const muted = dark ? "text-[#F5F3EE]/75 hover:text-white" : "text-slate-600 hover:text-slate-950";
  const items = data?.items ?? [];

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="notification-bell-panel"
        aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : "Thông báo"}
        onClick={toggleOpen}
        className={`relative rounded-full p-2 ${muted}`}
      >
        <Bell className="h-4 w-4" />
        {badge ? (
          <span
            aria-hidden="true"
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-0.5 text-[9px] font-black leading-none text-white"
          >
            {badge}
          </span>
        ) : null}
      </button>

      {open && (
        <div
          id="notification-bell-panel"
          className="absolute right-0 z-50 mt-2 flex max-h-[min(70vh,28rem)] w-80 max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-slate-200 bg-white text-xs text-slate-800 shadow-2xl"
        >
          <div className="border-b border-slate-100 px-4 py-2.5">
            <p className="font-bold text-slate-900">Thông báo</p>
          </div>

          <div className="min-h-16 flex-1 overflow-y-auto">
            {loading && !data ? (
              <div className="flex items-center justify-center py-8" aria-live="polite">
                <Loader2 className="h-5 w-5 animate-spin text-[#0066CC]" aria-hidden="true" />
                <span className="sr-only">Đang tải thông báo</span>
              </div>
            ) : errorText && !data ? (
              <div className="px-4 py-6 text-center">
                <p role="alert" className="font-semibold text-red-700">
                  {errorText}
                </p>
                <button
                  type="button"
                  onClick={retry}
                  className="mt-3 rounded-full bg-slate-950 px-4 py-1.5 font-semibold text-white transition-colors hover:bg-[#0066CC]"
                >
                  Thử lại
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-slate-500">
                <BellOff className="h-6 w-6 text-slate-300" aria-hidden="true" />
                <p>Chưa có thông báo mới</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((notification) => {
                  const timeLabel = formatNotificationTimeVi(notification.createdAt);
                  const rowContent = (
                    <>
                      <span className="flex min-w-0 flex-1 items-start gap-2">
                        {!notification.readAt ? (
                          <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0066CC]" />
                        ) : (
                          <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span
                              className={`break-words ${notification.readAt ? "font-semibold text-slate-700" : "font-bold text-slate-950"}`}
                            >
                              {notification.title}
                            </span>
                            {timeLabel ? (
                              <time
                                dateTime={notification.createdAt}
                                className="shrink-0 whitespace-nowrap text-[10px] tabular-nums text-slate-400"
                              >
                                {timeLabel}
                              </time>
                            ) : null}
                          </span>
                          <span className="mt-0.5 line-clamp-2 block break-words text-[11px] leading-snug text-slate-500">
                            {notification.body}
                          </span>
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li key={notification.id}>
                      {isInternalHref(notification.href) ? (
                        <Link
                          href={notification.href}
                          onClick={() => handleRowClick(notification, true)}
                          className={`block px-4 py-3 transition-colors hover:bg-slate-50 ${notification.readAt ? "" : "bg-blue-50/40"}`}
                        >
                          {rowContent}
                        </Link>
                      ) : notification.readAt ? (
                        <div className="px-4 py-3">{rowContent}</div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleRowClick(notification, false)}
                          className="block w-full bg-blue-50/40 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                        >
                          {rowContent}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Link
            href="/me?tab=notifications"
            onClick={() => setOpen(false)}
            className="block border-t border-slate-100 px-4 py-2.5 text-center font-bold text-[#0066CC] transition-colors hover:bg-blue-50/60"
          >
            Xem tất cả
          </Link>
        </div>
      )}
    </div>
  );
}
