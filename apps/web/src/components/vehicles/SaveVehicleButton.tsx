"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { useAuth } from "@/hooks/useAuth";

export function SaveVehicleButton({ slug }: { slug: string }) {
  const { token, isLoggedIn } = useAuth();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  // A failed save must surface: silently reverting the button looked like the
  // save never happened, with no hint that the server rejected it.
  const [error, setError] = useState("");

  if (!isLoggedIn) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(`/vehicles/${slug}`)}`}
        className="inline-flex min-h-9 items-center text-xs font-bold uppercase tracking-[0.12em] text-[#111111] underline"
      >
        Đăng nhập để lưu xe
      </Link>
    );
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        disabled={pending || saved}
        onClick={() => {
          setPending(true);
          setError("");
          apiFetch("/me/saves", {
            method: "POST",
            token,
            body: JSON.stringify({ slug }),
          })
            .then(() => setSaved(true))
            .catch((err) => {
              setSaved(false);
              setError(apiErrorMessageVi(err));
            })
            .finally(() => setPending(false));
        }}
        className="rounded-full border border-black/15 px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] disabled:opacity-60"
      >
        {saved ? "Đã lưu" : pending ? "Đang lưu" : "Lưu xe"}
      </button>
      {error && (
        <span role="alert" className="text-[11px] font-semibold text-red-700">
          Chưa lưu được xe. {error}
        </span>
      )}
    </span>
  );
}
