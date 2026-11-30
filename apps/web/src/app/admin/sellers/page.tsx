"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Skeleton, SkeletonRows } from "@/components/admin/finance-ui/Skeleton";
import { EmptyRow } from "@/components/admin/finance-ui/EmptyState";

type Seller = {
  id: string;
  email: string;
  name: string;
  role: string;
  dealer: { id: string; name: string } | null;
  createdAt: string;
};

type Dealer = { id: string; name: string; province?: string };

const token = () => localStorage.getItem("autonova_token");

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8]";
const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500";
const primaryBtn =
  "rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00B4D8] disabled:cursor-not-allowed disabled:opacity-40";

export default function AdminSellers() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /** Email của người bán vừa tạo — được làm nổi bật ở đầu danh sách. */
  const [highlightEmail, setHighlightEmail] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [s, d] = await Promise.all([
        apiFetch<Seller[]>("/admin/sellers", { token: token() }),
        apiFetch<Dealer[]>("/dealers"),
      ]);
      setSellers(Array.isArray(s) ? s : []);
      setDealers(Array.isArray(d) ? d : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createSeller() {
    if (!email.trim() || !name.trim() || !dealerId) {
      setError("Vui lòng nhập email, tên và chọn đại lý cho người bán.");
      return;
    }
    if (password.length < 8) {
      setError("Mật khẩu phải có tối thiểu 8 ký tự.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/sellers", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          email: email.trim(),
          password,
          name: name.trim(),
          dealerId,
        }),
      });
      setNotice(`Đã tạo người bán ${email.trim()}.`);
      setHighlightEmail(email.trim());
      setEmail("");
      setPassword("");
      setName("");
      setDealerId("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Người bán vừa tạo luôn nổi ở đầu danh sách (giữ thứ tự gốc của phần còn lại).
  const orderedSellers = [...sellers].sort((a, b) => {
    if (a.email === highlightEmail) return -1;
    if (b.email === highlightEmail) return 1;
    return 0;
  });

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      <h1 className="text-xl font-extrabold text-slate-900">Quản lý người bán</h1>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Người bán</h2>
            <p className="text-xs text-slate-500">{loaded ? `${sellers.length} người bán` : "Đang tải dữ liệu…"}</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">ID</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Tên</th>
                <th className="px-3 py-2">Đại lý</th>
                <th className="px-3 py-2">Ngày tạo</th>
              </tr>
            </thead>
            <tbody>
              {!loaded ? (
                <SkeletonRows rows={5} cols={5} />
              ) : sellers.length === 0 ? (
                <EmptyRow
                  colSpan={5}
                  icon="person_add"
                  title="Chưa có người bán"
                  hint="Điền biểu mẫu “Tạo người bán” bên dưới rồi nhấn “Tạo người bán” để thêm người bán đầu tiên."
                />
              ) : (
                orderedSellers.map((s) => {
                  const isNew = s.email === highlightEmail;
                  return (
                    <tr key={s.id} className={`border-t border-slate-100 ${isNew ? "bg-emerald-50/70" : ""}`}>
                      <td className="px-3 py-2 font-mono text-xs text-slate-500">{s.id.slice(-8)}</td>
                      <td className="px-3 py-2">{s.email}</td>
                      <td className="px-3 py-2 font-semibold">
                        {s.name}
                        {isNew && (
                          <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                            Mới
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">{s.dealer?.name ?? <span className="text-slate-400">—</span>}</td>
                      <td className="px-3 py-2 text-xs">{new Date(s.createdAt).toLocaleString("vi-VN")}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-extrabold text-slate-900">Tạo người bán</h3>
          <p className="text-xs text-slate-500">Người bán mới đăng nhập bằng email và mật khẩu dưới đây</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className={labelClass}>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="seller@autonova.vn" />
            </label>
            <label className="block">
              <span className={labelClass}>Mật khẩu</span>
              <input
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
                placeholder="Tối thiểu 8 ký tự"
                aria-describedby="password-hint"
              />
              <span id="password-hint" className="mt-1 block text-[11px] text-slate-500">
                Mật khẩu tối thiểu 8 ký tự.
              </span>
            </label>
            <label className="block">
              <span className={labelClass}>Tên</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Nguyễn Văn A" />
            </label>
            <label className="block">
              <span className={labelClass}>Đại lý</span>
              {!loaded ? (
                <Skeleton className="h-[38px] w-full" />
              ) : (
                <select value={dealerId} onChange={(e) => setDealerId(e.target.value)} className={inputClass}>
                  <option value="">— Chọn đại lý —</option>
                  {dealers.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              )}
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={busy}
                onClick={createSeller}
                className={primaryBtn}
              >
                {busy ? "Đang xử lý…" : "Tạo người bán"}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
