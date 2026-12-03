"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { AI_FALLBACK_REPLY, consultReply } from "@/lib/storefront-ui";

const PROMPTS = ["Tóm tắt phiên bản đang bán", "Tầm hoạt động và pin", "Đặt lịch lái thử"];

export function VehicleAiPanel({ name, slug }: { name: string; slug: string }) {
  const [reply, setReply] = useState(AI_FALLBACK_REPLY);
  const [asked, setAsked] = useState(false);
  const [pending, setPending] = useState(false);

  async function ask(prompt: string) {
    setPending(true);
    setAsked(true);
    try {
      const result = await apiFetch<{ message?: { content?: string } }>("/chat/messages", {
        method: "POST",
        body: JSON.stringify({
          message: `${prompt} của ${name}`,
          pageContext: `/vehicles/${slug}`,
        }),
      });
      setReply(consultReply(result, false));
    } catch {
      setReply(consultReply(null, true));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="border-t border-[#C9C5BD]/20 bg-[#0B0B0C] px-6 py-16 text-[#F5F3EE] lg:px-16">
      <div className="mx-auto grid max-w-4xl gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#C9C5BD]">Tư vấn</p>
          <h2 className="font-display mt-2 text-3xl">Hỏi về {name}</h2>
        </div>
        <div>
          <div className="flex flex-wrap gap-2">
            {PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={pending}
                onClick={() => ask(prompt)}
                className="rounded-full border border-white/15 px-3 py-1.5 text-xs hover:border-[#E5DEC9]"
              >
                {prompt}
              </button>
            ))}
          </div>
          <p className="mt-4 min-h-16 text-sm leading-7 text-[#F5F3EE]/85">{pending ? "Đang soạn câu trả lời…" : asked ? reply : "Chọn một câu hỏi. Nếu bộ tư vấn gián đoạn, câu trả lời vẫn hiện ở đây."}</p>
        </div>
      </div>
    </section>
  );
}
