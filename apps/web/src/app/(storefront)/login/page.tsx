"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

export default function Login() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setLoading(true);
    setError("");
    setMsg("");

    try {
      const endpoint = mode === "login" ? "/auth/login" : "/auth/register";
      const payload =
        mode === "login"
          ? { email: email.trim(), password }
          : { name: name.trim(), email: email.trim(), password };
      const res = await apiFetch<any>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      localStorage.setItem("autonova_token", res.token);
      localStorage.setItem("autonova_user", JSON.stringify(res.user));
      setMsg(
        mode === "login"
          ? `Đăng nhập thành công! Xin chào ${res.user.name}`
          : `Đăng ký thành công! Chào mừng ${res.user.name} gia nhập VinFast ID`,
      );
      setTimeout(() => {
        const next = new URLSearchParams(window.location.search).get("next");
        router.push(next?.startsWith("/") && !next.startsWith("//") ? next : "/");
      }, 450);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-14">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-8 shadow-xl space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-[#002A5D] via-[#003F87] to-[#00B4D8] p-0.5 shadow-md mx-auto flex items-center justify-center">
            <div className="w-full h-full bg-white rounded-[10px] flex items-center justify-center">
              <svg className="w-7 h-7 text-[#003F87]" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 21.35L2.5 4h4.15L12 14.88 17.35 4h4.15L12 21.35z" />
              </svg>
            </div>
          </div>
          <h1 className="text-2xl font-extrabold text-[#003F87] tracking-tight">
            {mode === "login" ? "Đăng Nhập VinFast ID" : "Tạo Tài Khoản VinFast ID"}
          </h1>
          <p className="text-xs text-slate-500">
            Quản lý đơn hàng đặt cọc xe, lịch hẹn lái thử và dịch vụ hậu mãi.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
              setMsg("");
            }}
            className={`py-2 rounded-lg transition-all ${
              mode === "login" ? "bg-white text-[#003F87] shadow-sm" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
              setMsg("");
            }}
            className={`py-2 rounded-lg transition-all ${
              mode === "register" ? "bg-white text-[#003F87] shadow-sm" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Đăng ký mới
          </button>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">
            {error}
          </div>
        )}

        {msg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-semibold">
            {msg}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4 text-xs">
          {mode === "register" && (
            <div>
              <label className="block text-slate-700 font-semibold mb-1">Họ và tên</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 focus:border-[#003F87] outline-none"
                placeholder="Nguyễn Văn A"
              />
            </div>
          )}

          <div>
            <label className="block text-slate-700 font-semibold mb-1">Email / Tài khoản</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 focus:border-[#003F87] outline-none"
              placeholder="example@vinfast.vn"
            />
          </div>

          <div>
            <label className="block text-slate-700 font-semibold mb-1">
              Mật khẩu {mode === "register" && <span className="font-normal text-slate-400">(tối thiểu 8 ký tự)</span>}
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === "register" ? 8 : undefined}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 pr-10 focus:border-[#003F87] outline-none"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <span className="material-symbols-outlined text-lg">
                  {showPassword ? "visibility_off" : "visibility"}
                </span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#003F87] hover:bg-[#002D62] text-white text-xs font-bold py-3 rounded-xl shadow transition-all disabled:opacity-50"
          >
            {loading
              ? "Đang xác thực..."
              : mode === "login"
                ? "Đăng nhập ngay"
                : "Tạo tài khoản & Đăng nhập"}
          </button>
        </form>

        <div className="text-center pt-2">
          <Link href="/" className="text-xs text-[#003F87] font-semibold hover:underline">
            ← Quay lại trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}
