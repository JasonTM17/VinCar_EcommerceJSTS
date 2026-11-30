"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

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

const inputClass = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900";
const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500";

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

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</p>}
      {notice && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      <h1 className="text-xl font-extrabold text-slate-900">Quản lý người bán</h1>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Người bán</h2>
            <p className="text-xs text-slate-500">{sellers.length} người bán</p>
          </div>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Tên</th>
                <th className="px-3 py-2">Đại lý</th>
                <th className="px-3 py-2">Ngày tạo</th>
              </tr>
            </thead>
            <tbody>
              {sellers.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-slate-500">Chưa có người bán nào.</td>
                </tr>
              )}
              {sellers.map((s) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">{s.email}</td>
                  <td className="px-3 py-2 font-semibold">{s.name}</td>
                  <td className="px-3 py-2">{s.dealer?.name ?? <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-2 text-xs">{new Date(s.createdAt).toLocaleString("vi-VN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <h3 className="text-sm font-extrabold text-slate-900">Tạo người bán</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className={labelClass}>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="seller@autonova.vn" />
            </label>
            <label className="block">
              <span className={labelClass}>Mật khẩu</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} placeholder="Tối thiểu 8 ký tự" />
            </label>
            <label className="block">
              <span className={labelClass}>Tên</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Nguyễn Văn A" />
            </label>
            <label className="block">
              <span className={labelClass}>Đại lý</span>
              <select value={dealerId} onChange={(e) => setDealerId(e.target.value)} className={inputClass}>
                <option value="">— Chọn đại lý —</option>
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={busy}
                onClick={createSeller}
                className="rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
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
