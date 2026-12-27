"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import type { CmsBlock, CmsCtaLink } from "@/lib/cms";

const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#003F87] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";
const textarea = `${input} min-h-24 resize-y`;
const smallButton = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-300 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-35";

const BLOCK_TYPE_LABELS: Record<CmsBlock["type"], string> = {
  hero: "Khối mở đầu",
  "rich-text": "Văn bản",
  faq: "Câu hỏi thường gặp",
  image: "Hình ảnh",
  cta: "Kêu gọi hành động",
  "vehicle-grid": "Lưới xe",
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</span>{children}</label>;
}

function CtaFields({ value, onChange }: { value: CmsCtaLink; onChange: (value: CmsCtaLink) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nhãn nút kêu gọi"><input className={input} value={value.label} onChange={(e) => onChange({ ...value, label: e.target.value })} /></Field>
      <Field label="Liên kết"><input className={input} value={value.href} onChange={(e) => onChange({ ...value, href: e.target.value })} placeholder="/vehicles/lv-sport-gt" /></Field>
    </div>
  );
}

function createBlock(type: CmsBlock["type"]): CmsBlock {
  switch (type) {
    case "hero":
      return { type, eyebrow: "", title: "", subtitle: "", description: "", vehicleSlug: "lv-sport-gt", image: "/assets/cars/hero-transparent/lv-sport-gt.webp", primaryCta: { label: "Khám phá", href: "/vehicles/lv-sport-gt" } };
    case "rich-text":
      return { type, heading: "", text: "" };
    case "faq":
      return { type, heading: "", items: [{ question: "", answer: "" }] };
    case "image":
      return { type, url: "/assets/cars/campaign/story-detail.webp", alt: "", caption: "" };
    case "cta":
      return { type, title: "", text: "", cta: { label: "Đặt lịch lái thử", href: "/test-drive" } };
    case "vehicle-grid":
      return { type, heading: "", subheading: "", vehicles: [{ slug: "lv-sport-gt" }] };
  }
}

export function CmsBlocksEditor({ value, onChange }: { value: CmsBlock[]; onChange: (blocks: CmsBlock[]) => void }) {
  function update(index: number, block: CmsBlock) {
    onChange(value.map((entry, entryIndex) => (entryIndex === index ? block : entry)));
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= value.length) return;
    const next = [...value];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  return (
    <div className="space-y-4">
      {value.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">Chưa có khối nội dung.</div>}
      {value.map((block, index) => (
        <section key={index} className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
            <span className="rounded-lg bg-[#003F87]/10 px-2.5 py-1 text-xs font-extrabold text-[#003F87]">{index + 1} · {BLOCK_TYPE_LABELS[block.type]}</span>
            <div className="ml-auto flex gap-1.5">
              <button type="button" className={smallButton} disabled={index === 0} onClick={() => move(index, -1)} aria-label="Đưa lên"><ArrowUp className="w-4 h-4" /></button>
              <button type="button" className={smallButton} disabled={index === value.length - 1} onClick={() => move(index, 1)} aria-label="Đưa xuống"><ArrowDown className="w-4 h-4" /></button>
              <button type="button" className={`${smallButton} text-red-600`} onClick={() => onChange(value.filter((_, entryIndex) => entryIndex !== index))} aria-label="Xóa khối"><Trash2 className="w-4 h-4" /></button>
            </div>
          </header>
          <div className="grid gap-4 p-4">
            {block.type === "hero" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Dòng giới thiệu"><input className={input} value={block.eyebrow} onChange={(e) => update(index, { ...block, eyebrow: e.target.value })} /></Field>
                  <Field label="Xe"><input className={input} value={block.vehicleSlug} onChange={(e) => update(index, { ...block, vehicleSlug: e.target.value })} /></Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Tiêu đề"><input className={input} value={block.title} onChange={(e) => update(index, { ...block, title: e.target.value })} /></Field>
                  <Field label="Phụ đề"><input className={input} value={block.subtitle} onChange={(e) => update(index, { ...block, subtitle: e.target.value })} /></Field>
                </div>
                <Field label="Mô tả"><textarea className={textarea} value={block.description} onChange={(e) => update(index, { ...block, description: e.target.value })} /></Field>
                <Field label="Ảnh"><input className={input} value={block.image} onChange={(e) => update(index, { ...block, image: e.target.value })} /></Field>
                <CtaFields value={block.primaryCta} onChange={(primaryCta) => update(index, { ...block, primaryCta })} />
                {block.secondaryCta ? (
                  <div className="rounded-xl border border-slate-200 p-3">
                    <div className="mb-3 flex items-center justify-between"><span className="text-xs font-bold text-slate-600">Nút kêu gọi phụ</span><button type="button" className={smallButton} onClick={() => update(index, { ...block, secondaryCta: undefined })}>Bỏ</button></div>
                    <CtaFields value={block.secondaryCta} onChange={(secondaryCta) => update(index, { ...block, secondaryCta })} />
                  </div>
                ) : <button type="button" className={smallButton} onClick={() => update(index, { ...block, secondaryCta: { label: "Chi tiết", href: `/vehicles/${block.vehicleSlug}` } })}>Thêm nút kêu gọi phụ</button>}
              </>
            )}
            {block.type === "rich-text" && (
              <>
                <Field label="Tiêu đề"><input className={input} value={block.heading ?? ""} onChange={(e) => update(index, { ...block, heading: e.target.value })} /></Field>
                <Field label="Nội dung"><textarea className={`${textarea} min-h-36`} value={block.text} onChange={(e) => update(index, { ...block, text: e.target.value })} /></Field>
              </>
            )}
            {block.type === "faq" && (
              <>
                <Field label="Tiêu đề"><input className={input} value={block.heading ?? ""} onChange={(e) => update(index, { ...block, heading: e.target.value })} /></Field>
                <div className="space-y-3">
                  {block.items.map((item, itemIndex) => (
                    <div key={itemIndex} className="rounded-xl border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">Câu hỏi {itemIndex + 1}</span>
                        <button
                          type="button"
                          className={`${smallButton} text-red-600`}
                          disabled={block.items.length <= 1}
                          onClick={() => update(index, { ...block, items: block.items.filter((_, i) => i !== itemIndex) })}
                        >Xóa</button>
                      </div>
                      <Field label="Câu hỏi"><input className={input} value={item.question} onChange={(e) => update(index, { ...block, items: block.items.map((it, i) => i === itemIndex ? { ...it, question: e.target.value } : it) })} /></Field>
                      <Field label="Câu trả lời"><textarea className={textarea} value={item.answer} onChange={(e) => update(index, { ...block, items: block.items.map((it, i) => i === itemIndex ? { ...it, answer: e.target.value } : it) })} /></Field>
                    </div>
                  ))}
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() => update(index, { ...block, items: [...block.items, { question: "", answer: "" }] })}
                  >+ Thêm câu hỏi</button>
                </div>
              </>
            )}
            {block.type === "image" && (
              <>
                <Field label="Ảnh"><input className={input} value={block.url} onChange={(e) => update(index, { ...block, url: e.target.value })} /></Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Văn bản thay thế"><input className={input} value={block.alt} onChange={(e) => update(index, { ...block, alt: e.target.value })} /></Field>
                  <Field label="Chú thích"><input className={input} value={block.caption ?? ""} onChange={(e) => update(index, { ...block, caption: e.target.value })} /></Field>
                </div>
              </>
            )}
            {block.type === "cta" && (
              <>
                <Field label="Tiêu đề"><input className={input} value={block.title} onChange={(e) => update(index, { ...block, title: e.target.value })} /></Field>
                <Field label="Nội dung"><textarea className={textarea} value={block.text} onChange={(e) => update(index, { ...block, text: e.target.value })} /></Field>
                <CtaFields value={block.cta} onChange={(cta) => update(index, { ...block, cta })} />
              </>
            )}
            {block.type === "vehicle-grid" && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Tiêu đề"><input className={input} value={block.heading ?? ""} onChange={(e) => update(index, { ...block, heading: e.target.value })} /></Field>
                  <Field label="Phụ đề"><input className={input} value={block.subheading ?? ""} onChange={(e) => update(index, { ...block, subheading: e.target.value })} /></Field>
                </div>
                <Field label="Đường dẫn xe — mỗi dòng một xe"><textarea className={textarea} value={block.vehicles.map((vehicle) => vehicle.slug).join("\n")} onChange={(e) => update(index, { ...block, vehicles: e.target.value.split(/[\n,]+/).map((slug) => slug.trim()).filter(Boolean).map((slug) => ({ slug })) })} /></Field>
              </>
            )}
          </div>
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Thêm khối</span>
        {(["hero", "rich-text", "faq", "image", "cta", "vehicle-grid"] as const).map((type) => (
          <button key={type} type="button" className={smallButton} onClick={() => onChange([...value, createBlock(type)])}>{BLOCK_TYPE_LABELS[type]}</button>
        ))}
      </div>
    </div>
  );
}
