"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { apiFetch, ApiError } from "@/lib/api";
import { sellerToken } from "@/app/seller/_shared";

type GuardStatus = "checking" | "anonymous" | "forbidden" | "allowed";

export function SellerGuard({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<GuardStatus>("checking");

  useEffect(() => {
    let cancelled = false;
    const token = sellerToken();
    if (!token) {
      setStatus("anonymous");
      return;
    }
    apiFetch<unknown>("/selling/overview", { token })
      .then(() => {
        if (!cancelled) setStatus("allowed");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setStatus("forbidden");
          return;
        }
        // Transport/server errors are not permission problems: allow the page
        // through so its own data fetch can surface the error banner.
        setStatus("allowed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "checking") {
    return (
      <p className="py-16 text-center text-sm font-semibold text-slate-500">
        Đang kiểm tra quyền người bán…
      </p>
    );
  }

  if (status === "anonymous") {
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <span className="material-symbols-outlined mx-auto mb-3 block text-3xl text-slate-400">
          lock
        </span>
        <h2 className="text-xl font-extrabold text-slate-900">Yêu cầu đăng nhập</h2>
        <p className="mt-2 text-sm text-slate-500">
          Vui lòng đăng nhập để tiếp tục vào cổng người bán.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-block rounded-lg bg-[#003F87] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#002D62]"
        >
          Đăng nhập
        </Link>
      </section>
    );
  }

  if (status === "forbidden") {
    return (
      <section className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <span className="material-symbols-outlined mx-auto mb-3 block text-3xl text-red-500">
          no_accounts
        </span>
        <h2 className="text-xl font-extrabold text-slate-900">Không có quyền truy cập</h2>
        <p className="mt-2 text-sm font-semibold text-red-600">
          Tài khoản của bạn không có quyền người bán.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-lg border-2 border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50"
        >
          Về cửa hàng
        </Link>
      </section>
    );
  }

  return <>{children}</>;
}
