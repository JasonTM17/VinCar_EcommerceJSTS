"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { BRAND_MARK_IMAGE } from "@/lib/car-assets";
import { STORAGE_KEYS, clearAccountScopedStorage } from "@/lib/storage-keys";
import { mergeGuestCart } from "@/lib/guest-cart-merge";
import { notifyAuthChanged } from "@/hooks/useAuth";
import { clearJourney } from "@/lib/growth-events";
import { isSafeInternalPath } from "@/lib/formatters";
import { DEMO_ACCOUNTS, demoAccountsVisible, demoLoginDestination } from "@/lib/demo-accounts";

export default function Login() {
  const router = useRouter();
  const showDemoAccounts = demoAccountsVisible();
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("login");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    const tokenFromLink = params.get("resetToken");
    if (tokenFromLink) {
      setResetToken(tokenFromLink);
      setMode("reset");
    } else if (tab === "register") {
      setMode("register");
    }
  }, []);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [marketingEmail, setMarketingEmail] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) window.clearTimeout(redirectTimerRef.current);
    };
  }, []);

  function switchMode(nextMode: "login" | "register" | "forgot" | "reset") {
    setMode(nextMode);
    setLoading(false);
    setError("");
    setMsg("");
  }

  function completeLogin(res: { token: string; user?: { name?: string } | null }) {
    // Never carry an anonymous or previous-account session/history into this account.
    // A guest login keeps the quote/configuration it was building for checkout.
    const previousToken = localStorage.getItem(STORAGE_KEYS.token);
    clearJourney();
    if (previousToken) clearAccountScopedStorage();
    localStorage.setItem(STORAGE_KEYS.token, res.token);
    localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(res.user));
    // Merge the guest cart in the background; sign-in/redirect must not block on it.
    void mergeGuestCart(res.token).catch(() => undefined);
    notifyAuthChanged();
  }

  function redirectAfterLogin(fallback: string) {
    redirectTimerRef.current = window.setTimeout(() => {
      const next = new URLSearchParams(window.location.search).get("next");
      router.push(isSafeInternalPath(next) ? next : fallback);
    }, 450);
  }

  async function quickLogin(account: (typeof DEMO_ACCOUNTS)[number]) {
    if (loading) return;
    setError("");
    setMsg("");
    setEmail(account.email);
    setPassword(account.password);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: { name?: string } }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: account.email, password: account.password }),
      });
      completeLogin(res);
      setMsg(`Đăng nhập thành công! Xin chào ${res.user?.name ?? account.roleLabel}`);
      redirectAfterLogin(demoLoginDestination(account, new URLSearchParams(window.location.search).get("next")));
    } catch (err) {
      setError(
        apiErrorMessageVi(err, {
          401: "Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại rồi thử lại.",
        }),
      );
    } finally {
      setLoading(false);
    }
  }

  async function submit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setError("");
    setMsg("");

    const trimmedEmail = email.trim();
    if (mode === "register" && name.trim().length < 2) {
      setError("Vui lòng nhập họ và tên (tối thiểu 2 ký tự).");
      return;
    }
    if (mode !== "reset" && (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail))) {
      setError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    if (mode !== "forgot") {
      const minLen = mode === "register" || mode === "reset" ? 8 : 1;
      if (password.length < minLen) {
        setError(minLen === 8 ? "Mật khẩu phải có ít nhất 8 ký tự." : "Vui lòng nhập mật khẩu.");
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === "forgot") {
        const res = await apiFetch<{ message: string; resetToken?: string }>("/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: email.trim() }),
        });
        setMsg(res.message);
        setPassword("");
        if (res.resetToken) {
          // Development/test only: email delivery is a no-op there, so the
          // API echoes the token to keep local reset testing possible.
          setResetToken(res.resetToken);
          setMode("reset");
        }
        return;
      }

      if (mode === "reset") {
        if (!resetToken.trim()) {
          setError("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu lại.");
          return;
        }
        await apiFetch<{ message: string }>("/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({ token: resetToken.trim(), newPassword: password }),
        });
        setMsg("Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.");
        setPassword("");
        setResetToken("");
        setMode("login");
        if (typeof window !== "undefined") {
          const next = new URLSearchParams(window.location.search).get("next");
          const target = isSafeInternalPath(next) ? `/login?next=${encodeURIComponent(next)}` : "/login";
          window.history.replaceState(null, "", target);
        }
        return;
      }

      const endpoint = mode === "login" ? "/auth/login" : "/auth/register";
      const payload =
        mode === "login"
          ? { email: email.trim(), password }
          : { name: name.trim(), email: email.trim(), password, marketingEmail };
      const res = await apiFetch<any>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      completeLogin(res);
      setMsg(
        mode === "login"
          ? `Đăng nhập thành công! Xin chào ${res.user.name}`
          : `Đăng ký thành công! Chào mừng ${res.user.name} đến với Lạc Việt EV`,
      );
      redirectAfterLogin("/");
    } catch (err) {
      // Status-keyed Vietnamese copy only — the raw server message stays in
      // the error object for logs and never reaches the UI (F-41).
      setError(
        apiErrorMessageVi(err, {
          400: mode === "reset" ? "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn." : "Thông tin không hợp lệ. Vui lòng kiểm tra lại.",
          // On this form a 401 is a failed login and a 409 a duplicate
          // registration email, so both get context-specific copy.
          401: "Email hoặc mật khẩu chưa đúng. Vui lòng kiểm tra lại rồi thử lại.",
          409: "Email này đã đăng ký tài khoản Lạc Việt ID. Vui lòng đăng nhập hoặc dùng email khác.",
        }),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-[80vh] flex items-center justify-center px-4 py-14 bg-[#FAFAFA]">
      <div className="w-full max-w-md bg-white rounded-3xl border border-slate-200 p-8 shadow-xl space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-full border border-slate-200 overflow-hidden bg-black mx-auto flex items-center justify-center shadow-md">
            <img src={BRAND_MARK_IMAGE} alt="Lạc Việt EV" className="w-full h-full object-cover" />
          </div>
          <h1 className="font-display text-3xl font-medium text-slate-950 tracking-tight">
            {mode === "login"
              ? "Đăng Nhập Lạc Việt ID"
              : mode === "register"
                ? "Tạo Tài Khoản Lạc Việt ID"
                : mode === "forgot"
                  ? "Quên Mật Khẩu"
                  : "Đặt Lại Mật Khẩu"}
          </h1>
          <p className="text-xs text-slate-500">
            Quản lý đơn hàng đặt cọc xe điện, lịch hẹn lái thử và dịch vụ hậu mãi.
          </p>
        </div>

        <div className="grid grid-cols-2 rounded-full bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            aria-pressed={mode === "login"}
            onClick={() => switchMode("login")}
            className={`py-2 rounded-full transition-all cursor-pointer ${
              mode === "login" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            aria-pressed={mode === "register"}
            onClick={() => switchMode("register")}
            className={`py-2 rounded-full transition-all cursor-pointer ${
              mode === "register" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Đăng ký mới
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700">{error}</div>
        )}

        {msg && (
          <div role="status" className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-semibold">
            {msg}
          </div>
        )}

        <form onSubmit={submit} noValidate className="space-y-4 text-xs">
          {mode === "register" && (
            <div>
              <label htmlFor="login-name" className="block text-slate-700 font-semibold mb-1">Họ và tên</label>
              <input
                type="text"
                id="login-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                placeholder="Nguyễn Văn A"
              />
            </div>
          )}

          {mode !== "reset" && (
            <div>
              <label htmlFor="login-email" className="block text-slate-700 font-semibold mb-1">Email / Tài khoản</label>
              <input
                type="email"
                id="login-email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                placeholder="example@lacvietev.vn"
              />
            </div>
          )}

          {mode === "reset" && !resetToken && (
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Vui lòng mở liên kết đặt lại mật khẩu trong email để tiếp tục.
            </p>
          )}

          {mode !== "forgot" && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="login-password" className="block text-slate-700 font-semibold">
                  {mode === "reset" ? "Mật khẩu mới" : "Mật khẩu"}{" "}
                  {(mode === "register" || mode === "reset") && (
                    <span className="font-normal text-slate-500">(tối thiểu 8 ký tự)</span>
                  )}
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-[11px] font-semibold text-[#0066CC] hover:underline cursor-pointer"
                  >
                    Quên mật khẩu?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  id="login-password"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={mode === "register" || mode === "reset" ? 8 : undefined}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 pr-14 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  className="absolute right-1.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === "register" && (
            <label htmlFor="login-marketing-email" className="flex min-h-11 cursor-pointer items-start gap-2.5 text-[11px] leading-relaxed text-slate-600">
              <input
                id="login-marketing-email"
                type="checkbox"
                checked={marketingEmail}
                onChange={(e) => setMarketingEmail(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              />
              <span>Nhận email ưu đãi, khuyến mãi dịp đặc biệt từ Lạc Việt EV</span>
            </label>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3 rounded-full shadow transition-all disabled:opacity-50 cursor-pointer"
          >
            {loading
              ? "Đang xác thực..."
              : mode === "login"
                ? "Đăng nhập ngay"
                : mode === "register"
                  ? "Tạo tài khoản & Đăng nhập"
                  : mode === "forgot"
                    ? "Gửi yêu cầu đặt lại mật khẩu"
                    : "Xác nhận đổi mật khẩu"}
          </button>
        </form>

        {showDemoAccounts && mode === "login" && (
          <section
            aria-label="Tài khoản demo"
            className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-700">Tài khoản demo</h2>
              <span className="text-[10px] font-medium text-slate-500">Bấm để đăng nhập nhanh</span>
            </div>
            <ul className="mt-3 space-y-2">
              {DEMO_ACCOUNTS.map((account) => (
                <li key={account.id}>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void quickLogin(account)}
                    aria-label={`Đăng nhập nhanh ${account.roleLabel}: ${account.email}`}
                    className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left transition hover:border-[#0066CC] hover:bg-blue-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
                  >
                    <span className="min-w-0">
                      <span className="block text-[11px] font-bold text-[#0066CC]">{account.roleLabel}</span>
                      <span className="block break-all font-mono text-[11px] font-semibold text-slate-800">
                        {account.email}
                      </span>
                      <span className="block font-mono text-[10px] text-slate-500">{account.password}</span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-slate-500">{account.note}</span>
                    </span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700">
                      Dùng ngay
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              Tài khoản demo công khai, chỉ dùng cho thuyết trình.
            </p>
          </section>
        )}

        <div className="text-center pt-2">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center rounded-full px-2 text-xs font-semibold text-[#0066CC] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
          >
            ← Quay lại trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}
