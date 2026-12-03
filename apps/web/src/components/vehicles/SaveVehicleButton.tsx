"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";

export function SaveVehicleButton({ slug }: { slug: string }) {
  const { token, isLoggedIn } = useAuth();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  if (!isLoggedIn) {
    return (
      <Link href="/login" className="text-xs font-bold uppercase tracking-[0.12em] text-[#111111] underline">
        Đăng nhập để lưu xe
      </Link>
    );
  }

  return (
    <button
      type="button"
      disabled={pending || saved}
      onClick={() => {
        setPending(true);
        apiFetch("/me/saves", {
          method: "POST",
          token,
          body: JSON.stringify({ slug }),
        })
          .then(() => setSaved(true))
          .catch(() => setSaved(false))
          .finally(() => setPending(false));
      }}
      className="rounded-full border border-black/15 px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] disabled:opacity-60"
    >
      {saved ? "Đã lưu" : pending ? "Đang lưu" : "Lưu xe"}
    </button>
  );
}
