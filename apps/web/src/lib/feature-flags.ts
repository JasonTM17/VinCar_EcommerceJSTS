"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

/**
 * Public GET /feature-flags returns [{ key, enabled }]. The promise is cached
 * module-level so every gate on the page shares one request. A failed fetch
 * resolves to {} and every gate then reports `null` (unknown) — gates render
 * in that case and the API still enforces the flag fail-closed server-side.
 */
type FlagsSnapshot = { flags: Record<string, boolean>; unavailable: boolean };
let flagsPromise: Promise<FlagsSnapshot> | null = null;

/** Drops the cached snapshot so the next gate re-reads the server (used after an admin toggle). */
export function invalidateFeatureFlags(): void {
  flagsPromise = null;
}

function loadFeatureFlagsSnapshot(): Promise<FlagsSnapshot> {
  if (!flagsPromise) {
    flagsPromise = apiFetch<Array<{ key: string; enabled: boolean }>>("/feature-flags")
      .then((rows) => ({
        flags: Object.fromEntries((Array.isArray(rows) ? rows : []).map((row) => [row.key, row.enabled])),
        unavailable: false,
      }))
      .catch(() => ({ flags: {}, unavailable: true }));
  }
  return flagsPromise;
}

export function loadFeatureFlags(): Promise<Record<string, boolean>> {
  return loadFeatureFlagsSnapshot().then((snapshot) => snapshot.flags);
}

/**
 * `settled` distinguishes "still fetching" from "fetch failed / flag absent":
 * both leave `value` null so gates fail open and the API enforces, but a page
 * waiting on a specific flag can stop showing a loading state once settled.
 */
export function useFeatureFlagState(key: string): { value: boolean | null; settled: boolean } {
  const [state, setState] = useState<{ value: boolean | null; settled: boolean }>({ value: null, settled: false });
  useEffect(() => {
    let cancelled = false;
    void loadFeatureFlagsSnapshot().then((snapshot) => {
      if (!cancelled) setState({ value: key in snapshot.flags ? snapshot.flags[key] : null, settled: true });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return state;
}

/**
 * null = still loading or the flag list is unavailable (render - the server
 * enforces); false = flag confirmed off (hide the gated surface).
 */
export function useFeatureFlag(key: string): boolean | null {
  return useFeatureFlagState(key).value;
}
