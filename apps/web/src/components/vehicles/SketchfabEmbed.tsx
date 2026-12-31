"use client";

import { ChevronDown, ShieldCheck } from "lucide-react";
import type { SketchfabEmbedConfig } from "@/lib/vehicle-embeds";

export type SketchfabEmbedProps = {
  config: SketchfabEmbedConfig;
  className?: string;
  onLoad?: () => void;
  onError?: () => void;
  /** The parent controls when the frame enters the viewport. */
  loading?: "eager" | "lazy";
  /** Hoist preconnect/dns-prefetch hints for the viewer origins (stage renders its own earlier hints). */
  showResourceHints?: boolean;
};

const externalLinkProps = {
  target: "_blank",
  rel: "nofollow noopener noreferrer",
} as const;

/**
 * Public Sketchfab viewer with the attribution required by CC-BY and a direct
 * fallback link for networks that block third-party frames. The parent must
 * provide a sized, relative container; the viewer never autoplays by itself.
 */
export function SketchfabEmbed({
  config,
  className = "",
  onLoad,
  onError,
  loading = "lazy",
  showResourceHints = true,
}: SketchfabEmbedProps) {
  return (
    <div
      className={`flex h-full min-h-0 flex-col overflow-hidden bg-[#0B0B0C] text-[#F5F3EE] ${className}`}
      data-sketchfab-uid={config.modelUid}
    >
      {showResourceHints ? (
        <>
          <link rel="preconnect" href="https://sketchfab.com" />
          <link rel="preconnect" href="https://static.sketchfab.com" />
          <link rel="dns-prefetch" href="https://media.sketchfab.com" />
        </>
      ) : null}
      <div className="relative min-h-[140px] flex-1 bg-[#111216]">
        <iframe
          src={config.embedUrl}
          title={`${config.modelName} — mô hình 3D của ${config.authorName} trên Sketchfab`}
          className="absolute inset-0 h-full w-full border-0"
          allow="autoplay; fullscreen; xr-spatial-tracking"
          allowFullScreen
          loading={loading}
          onLoad={onLoad}
          onError={onError}
          data-sketchfab-iframe
        />
      </div>

      <details className="group relative shrink-0 border-t border-white/10 bg-[#0E0E10] text-[11px] text-white/60 open:bg-[#111216]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 outline-none transition-colors hover:bg-white/[0.03] hover:text-white/85 focus-visible:outline focus-visible:outline-1 focus-visible:outline-sky-300 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2 font-medium text-white/75">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sky-300" aria-hidden="true" />
            <span className="truncate">Nguồn model &amp; giấy phép</span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/45 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="absolute inset-x-0 bottom-full z-20 max-h-64 space-y-1.5 overflow-y-auto border border-white/10 bg-[#0E0E10] px-4 py-3 text-[10px] leading-5 shadow-[0_-12px_30px_rgba(0,0,0,0.35)]">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="inline-flex rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white/70">
              {config.fit === "exact" ? "Model theo dòng xe" : "Mô hình minh họa"}
            </span>
            <a {...externalLinkProps} href={config.modelUrl} className="text-sky-300 underline-offset-2 hover:underline">
              {config.modelName}
            </a>
            <span>trên</span>
            <a {...externalLinkProps} href="https://sketchfab.com" className="text-sky-300 underline-offset-2 hover:underline">
              Sketchfab
            </a>
          </p>
          <p>
            Tác giả:{" "}
            <a {...externalLinkProps} href={config.authorUrl} className="text-sky-300 underline-offset-2 hover:underline">
              {config.authorName}
            </a>
          </p>
          <p>
            {config.licenseLabel && config.licenseUrl ? (
              <>
                Giấy phép:{" "}
                <a {...externalLinkProps} href={config.licenseUrl} className="text-sky-300 underline-offset-2 hover:underline">
                  {config.licenseLabel}
                </a>
              </>
            ) : (
              <>
                Giấy phép:{" "}
                <a {...externalLinkProps} href={config.modelUrl} className="text-sky-300 underline-offset-2 hover:underline">
                  xem trên trang model Sketchfab
                </a>
              </>
            )}
          </p>
          <p className="border-t border-white/5 pt-2 text-white/45">
            Viewer giữ màu gốc của tác giả, không đồng bộ với bộ chọn màu của website.
          </p>
        </div>
      </details>
    </div>
  );
}
