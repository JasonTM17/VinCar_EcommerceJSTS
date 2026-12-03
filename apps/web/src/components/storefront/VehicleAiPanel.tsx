"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { consultReply } from "@/lib/storefront-ui";

const PROMPTS = ["Tóm tắt phiên bản đang bán", "Tầm hoạt động và pin", "Bảo hành pin", "Đặt lịch lái thử"];

type Citation = { title: string; href?: string | null };

type ConsultResponse = {
  message?: { content?: string | null };
  citations?: Citation[];
};

export function VehicleAiPanel({ name, slug }: { name: string; slug: string }) {
  const [reply, setReply] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [asked, setAsked] = useState(false);
  const [pending, setPending] = useState(false);

  async function ask(prompt: string) {
    setPending(true);
    setAsked(true);
    try {
      const result = await apiFetch<ConsultResponse>("/chat/messages", {
        method: "POST",
        body: JSON.stringify({
          message: `${prompt} của ${name}`,
          pageContext: `/vehicles/${slug}`,
        }),
      });
      setReply(consultReply(result, false));
      setCitations(result.citations ?? []);
    } catch {
      setReply(consultReply(null, true));
      setCitations([]);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="border-t border-black/[0.06] bg-white px-4 py-16 text-[#111111] sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-[1280px] gap-8 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF1B2D]">Tư vấn</p>
          <h2 className="mt-2 text-3xl font-extrabold uppercase tracking-[-0.02em]">Hỏi về {name}</h2>
        </div>
        <div className="lg:col-span-8">
          <div className="flex flex-wrap gap-2">
            {PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={pending}
                onClick={() => void ask(prompt)}
                className="rounded-full border border-black/10 bg-[#FAFAFA] px-3 py-1.5 text-xs font-semibold hover:border-[#FF1B2D] disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
          <p className="mt-4 min-h-16 text-sm leading-7 text-[#666666]">
            {pending ? "Đang soạn câu trả lời…" : asked ? reply : "Chọn một câu hỏi."}
          </p>
          {citations.length > 0 && (
            <div role="list" aria-label="Nguồn tham chiếu" className="mt-3 flex flex-wrap gap-1.5">
              {citations.map((citation, index) =>
                citation.href && citation.href.startsWith("/") ? (
                  <Link
                    key={`${citation.href}-${index}`}
                    href={citation.href}
                    role="listitem"
                    className="rounded-full border border-black/10 px-2.5 py-1 text-[11px] font-semibold text-[#666666] hover:border-[#FF1B2D] hover:text-[#FF1B2D]"
                  >
                    [{index + 1}] {citation.title}
                  </Link>
                ) : (
                  <span key={`${citation.title}-${index}`} role="listitem" className="rounded-full border border-black/10 px-2.5 py-1 text-[11px] font-semibold text-[#666666]">
                    [{index + 1}] {citation.title}
                  </span>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
