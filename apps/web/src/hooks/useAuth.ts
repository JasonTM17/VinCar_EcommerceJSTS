"use client";

import { useState, useEffect, useCallback } from "react";
import { apiFetch } from "@/lib/api";
import {clearJourney} from "@/lib/growth-events";
import { mergeGuestCart } from "@/lib/guest-cart-merge";
import { STORAGE_KEYS, clearAccountScopedStorage } from "@/lib/storage-keys";

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

const AUTH_CHANGED_EVENT = "lacviet-auth-changed";

export function notifyAuthChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  }
}

export function useAuth() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const syncFromStorage = useCallback(() => {
    try {
      const storedToken = localStorage.getItem(STORAGE_KEYS.token);
      const storedUser = localStorage.getItem(STORAGE_KEYS.user);
      setToken(storedToken || null);
      setUser(storedUser ? JSON.parse(storedUser) : null);
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    syncFromStorage();
    window.addEventListener(AUTH_CHANGED_EVENT, syncFromStorage);
    window.addEventListener("storage", syncFromStorage);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, syncFromStorage);
      window.removeEventListener("storage", syncFromStorage);
    };
  }, [syncFromStorage]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    // Anonymous browsing history/session must never follow a new sign-in, and
    // switching accounts in the same tab must rotate the growth session.
    // Only a prior signed-in account triggers clearing of its quote/config/chat.
    const previousToken = localStorage.getItem(STORAGE_KEYS.token);
    clearJourney();
    if (previousToken) clearAccountScopedStorage();
    localStorage.setItem(STORAGE_KEYS.token, res.token);
    localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(res.user));
    // Guest cart built before sign-in follows the customer into their account
    // in the background so sign-in never waits on up to 50 merge requests.
    void mergeGuestCart(res.token).catch(() => undefined);
    setToken(res.token);
    setUser(res.user);
    notifyAuthChanged();
    return res;
  }, []);

  const logout = useCallback(() => {
    const currentToken = localStorage.getItem(STORAGE_KEYS.token);
    if (currentToken) {
      // Server-side revocation: bumps the user's tokenVersion so every copied
      // or stale token is rejected. Best-effort — the local session still ends
      // immediately when the request fails or the token is already invalid.
      void apiFetch("/auth/logout", { method: "POST", token: currentToken }).catch(() => undefined);
    }
    clearJourney();
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.user);
    clearAccountScopedStorage();
    setToken(null);
    setUser(null);
    notifyAuthChanged();
  }, []);

  return {
    token,
    user,
    isLoggedIn: !!token,
    loading,
    login,
    logout,
  };
}
