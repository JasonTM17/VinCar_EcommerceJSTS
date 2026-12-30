"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { useAuth } from "@/hooks/useAuth";

export function SaveVehicleButton({ slug }: { slug: string }) {
  const { token, isLoggedIn } = useAuth();
  const pathname = usePathname();
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  // A failed save must surface: silently reverting the button looked like the
  // save never happened, with no hint that the server rejected it.
  const [error, setError] = useState("");

  // Reflect an existing save on mount so returning customers do not see
  // "Lưu xe" as if nothing had been saved.
  useEffect(() => {
    if (!isLoggedIn || !token) return;
    let cancelled = false;
    apiFetch<Array<{ slug: string }>>("/me/saves", { token })
      .then((rows) => {
        if (!cancelled && Array.isArray(rows) && rows.some((row) => row?.slug === slug)) setSaved(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, token, slug]);

  if (!isLoggedIn) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname || "/")}`}
        className="inline-flex min-h-11 items-center text-xs font-bold uppercase tracking-[0.12em] text-[#111111] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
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
        className="inline-flex min-h-11 items-center rounded-full border border-black/15 px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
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
