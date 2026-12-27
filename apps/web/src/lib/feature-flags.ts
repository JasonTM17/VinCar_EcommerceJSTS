"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

/**
 * Public GET /feature-flags returns [{ key, enabled }]. The promise is cached
 * module-level so every gate on the page shares one request. A failed fetch
 * resolves to {} and every gate then reports `null` (unknown) — gates render
 * in that case and the API still enforces the flag fail-closed server-side.
 */
let flagsPromise: Promise<Record<string, boolean>> | null = null;

/** Drops the cached snapshot so the next gate re-reads the server (used after an admin toggle). */
export function invalidateFeatureFlags(): void {
  flagsPromise = null;
}

export function loadFeatureFlags(): Promise<Record<string, boolean>> {
  if (!flagsPromise) {
    flagsPromise = apiFetch<Array<{ key: string; enabled: boolean }>>("/feature-flags")
      .then((rows) => Object.fromEntries((Array.isArray(rows) ? rows : []).map((row) => [row.key, row.enabled])))
      .catch(() => ({}));
  }
  return flagsPromise;
}

/**
 * null = still loading or the flag list is unavailable (render — the server
 * enforces); false = flag confirmed off (hide the gated surface).
 */
export function useFeatureFlag(key: string): boolean | null {
  const [value, setValue] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadFeatureFlags().then((flags) => {
      if (!cancelled) setValue(key in flags ? flags[key] : null);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return value;
}
