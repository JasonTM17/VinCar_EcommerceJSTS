"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Header } from "@/components/common/Header";
import { CustomerToolDialogs } from "@/components/storefront/CustomerToolDialogs";
import { StorefrontContext, type StorefrontValue } from "@/components/storefront/storefront-context";
import { apiFetch, type Vehicle } from "@/lib/api";
import {
  THEME_STORAGE_KEY,
  applyScrollLock,
  closedOverlay,
  dismissOverlays,
  openDialog,
  openMenu,
  themeFromStorage,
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
  const [vehicles, setVehicles] = useState<CatalogVehicle[]>([]);
  const [vehiclesStatus, setVehiclesStatus] = useState<StorefrontValue["vehiclesStatus"]>("loading");
  const [overlay, setOverlay] = useState<OverlayState>(closedOverlay);
  const [tool, setTool] = useState<ToolContext>(EMPTY_TOOL);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [themeReady, setThemeReady] = useState(false);

  useEffect(() => {
    setTheme(themeFromStorage(window.localStorage.getItem(THEME_STORAGE_KEY)));
    setThemeReady(true);
  }, []);

  useEffect(() => {
    if (!themeReady) return;
    if (theme === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme, themeReady]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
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
  }, []);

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
      overlay,
      tool,
      theme,
      openMenu: (id) => setOverlay((state) => openMenu(state, id)),
      toggleNarrow: () => setOverlay((state) => toggleNarrow(state)),
      openTool: (id, patch) => {
        if (patch) setTool((current) => ({ ...current, ...patch }));
        setOverlay(openDialog(id));
      },
      dismiss,
      toggleTheme: () => setTheme((current) => (current === "dark" ? "light" : "dark")),
    }),
    [vehicles, vehiclesStatus, overlay, tool, theme, dismiss],
  );

  return (
    <StorefrontContext.Provider value={value}>
      <div
        className={
          theme === "dark"
            ? "storefront-shell flex min-h-screen flex-1 flex-col bg-[#0B0B0C] text-[#F5F3EE]"
            : "storefront-shell flex min-h-screen flex-1 flex-col bg-white text-slate-900"
        }
      >
        <Header />
        <div className="flex-1">{children}</div>
        <CustomerToolDialogs />
      </div>
    </StorefrontContext.Provider>
  );
}
