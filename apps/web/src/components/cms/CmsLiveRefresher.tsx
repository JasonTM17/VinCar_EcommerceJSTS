"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

export function CmsLiveRefresher({ slug }: { slug: string }) {
  const router = useRouter();
  const [live, setLive] = useState(false);

  useEffect(() => {
    const source = new EventSource(`${API_BASE}/cms/events`);
    source.addEventListener("ready", () => setLive(true));
    source.addEventListener("cms.published", (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as { slug?: string };
        if (data.slug === slug) router.refresh();
      } catch {
        // Ignore malformed lifecycle events; the next publish/heartbeat keeps the stream alive.
      }
    });
    source.onerror = () => setLive(false);
    return () => source.close();
  }, [router, slug]);

  return (
    <span className="fixed bottom-5 left-5 z-40 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-bold text-slate-600 shadow-lg backdrop-blur">
      <span className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-slate-300"}`} />
      {live ? "CMS Live" : "CMS Live đang kết nối"}
    </span>
  );
}
