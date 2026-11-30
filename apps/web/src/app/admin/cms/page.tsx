"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import type { AdminCmsPageSummary } from "@/lib/cms";

type ListResponse = { data: AdminCmsPageSummary[]; meta: { total: number; page: number; pages: number } };

const input = "rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#003F87]";
const statusStyle: Record<string, string> = {
  DRAFT: "bg-amber-100 text-amber-800",
  PUBLISHED: "bg-emerald-100 text-emerald-800",
  ARCHIVED: "bg-slate-200 text-slate-700",
};

function token() {
  return localStorage.getItem("autonova_token");
}

export default function AdminCmsPages() {
  const router = useRouter();
  const [pages, setPages] = useState<AdminCmsPageSummary[]>([]);
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch<ListResponse>("/admin/cms/pages?limit=50", { token: token() });
      setPages(response.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createPage(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const created = await apiFetch<AdminCmsPageSummary>("/admin/cms/pages", {
        method: "POST",
        token: token(),
        body: JSON.stringify({ slug, title, blocks: [] }),
      });
      router.push(`/admin/cms/${created.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-extrabold text-slate-900">Tạo trang CMS</h2>
        <form onSubmit={createPage} className="mt-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug-trang" className={input} />
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tiêu đề trang" className={input} />
          <button disabled={saving} className="rounded-lg bg-[#003F87] px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Đang tạo…" : "Tạo trang"}</button>
        </form>
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-3">Trang</th><th className="px-4 py-3">Slug</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Bản published</th><th className="px-4 py-3">Cập nhật</th><th className="px-4 py-3 text-right">Thao tác</th></tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Đang tải…</td></tr>}
              {!loading && pages.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Chưa có trang CMS.</td></tr>}
              {pages.map((page) => (
                <tr key={page.id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-bold text-slate-900">{page.title}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600">/{page.slug}</td>
                  <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle[page.status]}`}>{page.status}</span></td>
                  <td className="px-4 py-3 text-slate-600">{page.publishedVersion ?? "—"}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{new Date(page.updatedAt).toLocaleString("vi-VN")}</td>
                  <td className="px-4 py-3"><div className="flex justify-end gap-2"><Link className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700" href={`/admin/cms/${page.id}`}>Sửa</Link>{page.status === "PUBLISHED" && <Link className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-[#003F87]" href={`/cms/${page.slug}`} target="_blank">Xem</Link>}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
