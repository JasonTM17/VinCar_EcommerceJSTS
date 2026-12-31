"use client";

import { createContext, useContext } from "react";
import type { CatalogVehicle, NavId, OverlayState, ToolContext, ToolId } from "@/lib/storefront-ui";

export type StorefrontValue = {
  vehicles: CatalogVehicle[];
  vehiclesStatus: "loading" | "ready" | "error";
  retryVehicles: () => void;
  overlay: OverlayState;
  tool: ToolContext;
  openMenu: (id: NavId) => void;
  toggleNarrow: () => void;
  openTool: (id: ToolId, patch?: Partial<ToolContext>) => void;
  dismiss: () => void;
};

export const StorefrontContext = createContext<StorefrontValue | null>(null);

export function useStorefront() {
  const value = useContext(StorefrontContext);
  if (!value) throw new Error("useStorefront must be used inside StorefrontShell");
  return value;
}
