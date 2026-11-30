"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import type { AdminCmsPageDetail, CmsBlock } from "@/lib/cms";
import { CmsBlocksEditor } from "@/components/admin/cms/CmsBlocksEditor";

const input = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#003F87]";
const button = "rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const primary = "rounded-lg bg-[#003F87] px-4 py-2 text-xs font-bold text-white hover:bg-[#002D62] disabled:opacity-40";

function token() { return localStorage.getItem("autonova_token"); }

export default function AdminCmsEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [page, setPage] = useState<AdminCmsPageDetail | null>(null);
  const [title, setTitle] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [blocks, setBlocks] = useState<CmsBlock[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const detail = await apiFetch<AdminCmsPageDetail>(`/admin/cms/pages/${id}`, { token: token() });
      setPage(detail);
      setTitle(detail.title);
      setSeoTitle(detail.seoTitle ?? "");
      setSeoDescription(detail.seoDescription ?? "");
      setBlocks(detail.blocks);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  async function action(name: string, path: string, method = "POST", body?: unknown, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(name); setError(""); setNotice("");
    try {
      await apiFetch(path, { method, token: token(), ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      setNotice("Đã lưu thay đổi.");
      setNote("");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  }

  if (!page) return <div className="rounded-2xl border bg-white p-8 text-center text-sm text-slate-500">{error || "Đang tải trang CMS…"}</div>;

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1"><h2 className="truncate text-xl font-extrabold text-slate-900">{page.title}</h2><p className="font-mono text-xs text-slate-500">/cms/{page.slug}</p></div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{page.status}</span>
            {page.status === "PUBLISHED" && <Link href={`/cms/${page.slug}`} target="_blank" className={button}>Xem trang</Link>}
          </div>
          {(error || notice) && <div className="mt-4">{error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}{notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">{notice}</p>}</div>}
          <div className="mt-5 grid gap-4">
            <label className="block"><span className="mb-1 block text-xs font-bold text-slate-500">Tiêu đề</span><input className={input} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="block"><span className="mb-1 block text-xs font-bold text-slate-500">SEO title</span><input className={input} value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} /></label>
              <label className="block"><span className="mb-1 block text-xs font-bold text-slate-500">SEO description</span><input className={input} value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} /></label>
            </div>
            <label className="block"><span className="mb-1 block text-xs font-bold text-slate-500">Ghi chú revision</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nội dung thay đổi" /></label>
          </div>
        </section>
        <CmsBlocksEditor value={blocks} onChange={setBlocks} />
      </div>

      <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-extrabold text-slate-900">Xuất bản</h3>
          <div className="mt-4 grid gap-2">
            <button disabled={!!busy} onClick={() => void action("save", `/admin/cms/pages/${id}`, "PATCH", { title, blocks, seoTitle: seoTitle || null, seoDescription: seoDescription || null, note: note || undefined })} className={primary}>{busy === "save" ? "Đang lưu…" : "Lưu bản nháp"}</button>
            <button disabled={!!busy} onClick={() => void action("publish", `/admin/cms/pages/${id}/publish`)} className={button}>Publish</button>
            <button disabled={!!busy || page.status !== "PUBLISHED"} onClick={() => void action("unpublish", `/admin/cms/pages/${id}/unpublish`)} className={button}>Unpublish</button>
            <button disabled={!!busy || page.status === "ARCHIVED"} onClick={() => void action("archive", `/admin/cms/pages/${id}/archive`, "POST", undefined, "Lưu trữ trang này? Trang sẽ không còn hiển thị công khai.")} className={`${button} text-red-600`}>Archive</button>
          </div>
          <dl className="mt-5 space-y-2 text-xs text-slate-600">
            <div className="flex justify-between"><dt>Bản published</dt><dd className="font-bold">{page.publishedVersion ?? "—"}</dd></div>
            <div className="flex justify-between"><dt>Publish lúc</dt><dd className="font-bold">{page.publishedAt ? new Date(page.publishedAt).toLocaleString("vi-VN") : "—"}</dd></div>
          </dl>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-extrabold text-slate-900">Revisions</h3>
          <div className="mt-4 space-y-3">
            {page.revisions.map((revision) => (
              <div key={revision.id} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2"><strong className="text-sm">v{revision.version}</strong><span className="text-[11px] text-slate-500">{new Date(revision.createdAt).toLocaleDateString("vi-VN")}</span></div>
                {revision.note && <p className="mt-1 text-xs text-slate-500">{revision.note}</p>}
                <button disabled={!!busy} onClick={() => void action(`restore-${revision.id}`, `/admin/cms/pages/${id}/revisions/${revision.id}/restore`, "POST", undefined, `Khôi phục revision v${revision.version} thành bản nháp mới?`)} className={`${button} mt-2 w-full`}>Khôi phục</button>
              </div>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}
