"use client";

import { useState, useEffect, useCallback } from "react";
import { apiFetch } from "@/lib/api";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

export function useAuth() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const storedToken = localStorage.getItem(STORAGE_KEYS.token);
      const storedUser = localStorage.getItem(STORAGE_KEYS.user);
      if (storedToken) setToken(storedToken);
      if (storedUser) setUser(JSON.parse(storedUser));
    } catch {
      // ignore JSON parse error
    } finally {
      setLoading(false);
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem(STORAGE_KEYS.token, res.token);
    localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(res.user));
    setToken(res.token);
    setUser(res.user);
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
    localStorage.removeItem(STORAGE_KEYS.token);
    localStorage.removeItem(STORAGE_KEYS.user);
    setToken(null);
    setUser(null);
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
