"use client";

import type { SketchfabEmbedConfig } from "@/lib/vehicle-embeds";

export type SketchfabEmbedProps = {
  config: SketchfabEmbedConfig;
  className?: string;
  onLoad?: () => void;
  onError?: () => void;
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
export function SketchfabEmbed({ config, className = "", onLoad, onError }: SketchfabEmbedProps) {
  return (
    <div
      className={`flex h-full min-h-0 flex-col overflow-hidden bg-[#0B0B0C] text-[#F5F3EE] ${className}`}
      data-sketchfab-uid={config.modelUid}
    >
      <div className="relative min-h-[140px] flex-1 bg-[#111216]">
        <iframe
          src={config.embedUrl}
          title={`${config.modelName} — mô hình 3D của ${config.authorName} trên Sketchfab`}
          className="absolute inset-0 h-full w-full border-0"
          allow="autoplay; fullscreen; xr-spatial-tracking"
          allowFullScreen
          loading="lazy"
          onLoad={onLoad}
          onError={onError}
          data-sketchfab-iframe
        />
      </div>

      <div className="max-h-24 shrink-0 overflow-y-auto border-t border-white/10 bg-[#0E0E10] px-3 py-2 text-[10px] leading-relaxed text-white/55">
        <p>
          <span className="font-semibold text-white/75">
            {config.fit === "exact" ? "Model theo dòng xe" : "Mô hình minh họa"}:
          </span>{" "}
          <a {...externalLinkProps} href={config.modelUrl} className="text-sky-300 underline-offset-2 hover:underline">
            {config.modelName}
          </a>{" "}
          của{" "}
          <a {...externalLinkProps} href={config.authorUrl} className="text-sky-300 underline-offset-2 hover:underline">
            {config.authorName}
          </a>{" "}
          trên{" "}
          <a {...externalLinkProps} href="https://sketchfab.com" className="text-sky-300 underline-offset-2 hover:underline">
            Sketchfab
          </a>
          .
        </p>
        <p className="mt-1">
          {config.licenseLabel && config.licenseUrl ? (
            <>
              Giấy phép:{" "}
              <a {...externalLinkProps} href={config.licenseUrl} className="text-sky-300 underline-offset-2 hover:underline">
                {config.licenseLabel}
              </a>
              .{" "}
            </>
          ) : (
            <>
              Giấy phép:{" "}
              <a {...externalLinkProps} href={config.modelUrl} className="text-sky-300 underline-offset-2 hover:underline">
                xem trên trang model Sketchfab
              </a>
              .{" "}
            </>
          )}
          Viewer bên thứ ba giữ màu gốc của tác giả, không đồng bộ với bộ chọn màu của website.
        </p>
      </div>
    </div>
  );
}
