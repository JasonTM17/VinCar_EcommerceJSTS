"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Header } from "@/components/common/Header";
import { CustomerToolDialogs } from "@/components/storefront/CustomerToolDialogs";
import { StorefrontContext, type StorefrontValue } from "@/components/storefront/storefront-context";
import { apiFetch, type Vehicle } from "@/lib/api";
import { CATALOG_FETCH_TIMEOUT_MS, fetchCatalogWithRetry } from "@/lib/catalog-retry";
import {
  applyScrollLock,
  closedOverlay,
  dismissOverlays,
  openDialog,
  openMenu,
  toggleNarrow,
  type CatalogVehicle,
  type OverlayState,
  type ToolContext,
} from "@/lib/storefront-ui";

const EMPTY_TOOL: ToolContext = {
  modelSlug: null,
  techId: null,
  compareSlugs: [],
  costTab: "finance",
};

export function StorefrontShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [vehicles, setVehicles] = useState<CatalogVehicle[]>([]);
  const [vehiclesStatus, setVehiclesStatus] = useState<StorefrontValue["vehiclesStatus"]>("loading");
  const [vehiclesRetryKey, setVehiclesRetryKey] = useState(0);
  const [overlay, setOverlay] = useState<OverlayState>(closedOverlay);
  const [tool, setTool] = useState<ToolContext>(EMPTY_TOOL);
  // Captured in the click handler before a tool dialog mounts (child
  // autoFocus inputs can otherwise steal document.activeElement first).
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const retryVehicles = useCallback(() => {
    setVehiclesRetryKey((key) => key + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setVehiclesStatus("loading");
    fetchCatalogWithRetry(
      () => apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50", { timeoutMs: CATALOG_FETCH_TIMEOUT_MS }),
      { isCancelled: () => cancelled },
    )
      .then((response) => {
        if (cancelled) return;
        if (!Array.isArray(response.data)) {
          setVehicles([]);
          setVehiclesStatus("error");
          return;
        }
        setVehicles(response.data);
        setVehiclesStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setVehicles([]);
        setVehiclesStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [vehiclesRetryKey]);

  // Navigating (from a mega-menu link, tool dialog result, or back/forward)
  // always dismisses any open overlay and releases the scroll lock.
  useEffect(() => {
    setOverlay(closedOverlay());
  }, [pathname]);

  const dismiss = useCallback(() => setOverlay(dismissOverlays()), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dismiss]);

  useEffect(() => {
    applyScrollLock(overlay.scrollLocked);
    return () => applyScrollLock(false);
  }, [overlay.scrollLocked]);

  const value = useMemo<StorefrontValue>(
    () => ({
      vehicles,
      vehiclesStatus,
      retryVehicles,
      overlay,
      tool,
      openMenu: (id) => setOverlay((state) => openMenu(state, id)),
      toggleNarrow: () => setOverlay((state) => toggleNarrow(state)),
      openTool: (id, patch) => {
        const active = typeof document !== "undefined" ? document.activeElement : null;
        if (active instanceof HTMLElement && active !== document.body) returnFocusRef.current = active;
        if (patch) setTool((current) => ({ ...current, ...patch }));
        setOverlay(openDialog(id));
      },
      dismiss,
    }),
    [vehicles, vehiclesStatus, retryVehicles, overlay, tool, dismiss],
  );

  return (
    <StorefrontContext.Provider value={value}>
      <div className="storefront-shell flex min-h-screen flex-1 flex-col bg-white text-slate-900">
        <a href="#main-content" className="skip-link">
          Bỏ qua tới nội dung chính
        </a>
        <Header />
        <div id="main-content" tabIndex={-1} className="flex-1 outline-none">
          {children}
        </div>
        <CustomerToolDialogs returnFocusRef={returnFocusRef} />
      </div>
    </StorefrontContext.Provider>
  );
}
