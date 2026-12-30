"use client";

import { useEffect, useRef, useState } from "react";
import { useStorefront } from "@/components/storefront/storefront-context";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api";
import { useFeatureFlag } from "@/lib/feature-flags";
import { buildConfiguratorQuery } from "@/lib/configurator-share";
import { allowed, GROWTH_READY_EVENT, growthSession, track } from "@/lib/growth-events";
import { recordRecent, suggestion, week } from "@/lib/home-resume";
import type { Draft } from "@/components/customer/Garage";

type ResumeState = {
  token: string | null;
  slugs: string[];
  draft?: Draft;
  version: number;
};

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";
const RESUME_HIDDEN_KEY = "ev.resume_hidden";
const UNGROUPED_IMPRESSION = "ungrouped";

type ResumeImpressionMark = { sid: string; modes: string[] };

/**
 * `ev.resume` marks which impression modes were already sent in this session.
 * Modes are tracked separately (ungrouped/control/personal) so an ungrouped
 * baseline impression can never suppress a later eligible experiment arm.
 */
function readResumeImpressionMark(): ResumeImpressionMark | null {
  const raw = sessionStorage.getItem("ev.resume");
  if (!raw) return null;
  if (!raw.startsWith("{")) {
    // Legacy marker was just the session id and represented one ungrouped impression.
    return { sid: raw, modes: [UNGROUPED_IMPRESSION] };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { sid, modes } = parsed as { sid?: unknown; modes?: unknown };
    if (typeof sid !== "string" || !Array.isArray(modes)) return null;
    return { sid, modes: modes.filter((mode): mode is string => typeof mode === "string") };
  } catch {
    return null;
  }
}

function hasResumeImpression(sid: string, mode: string): boolean {
  const mark = readResumeImpressionMark();
  return mark?.sid === sid && mark.modes.includes(mode);
}

function recordResumeImpression(sid: string, mode: string): void {
  const current = readResumeImpressionMark();
  const modes = current?.sid === sid ? [...new Set([...current.modes, mode])] : [mode];
  sessionStorage.setItem("ev.resume", JSON.stringify({ sid, modes }));
}

function readResumeHidden(): boolean {
  try {
    return sessionStorage.getItem(RESUME_HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}

function writeResumeHidden(hidden: boolean): void {
  try {
    if (hidden) sessionStorage.setItem(RESUME_HIDDEN_KEY, "1");
    else sessionStorage.removeItem(RESUME_HIDDEN_KEY);
  } catch {
    // Storage unavailable: hiding still applies for the current render.
  }
}

export function HomeResume() {
  const flag = useFeatureFlag("homeResume");
  const garage = useFeatureFlag("garageDrafts");
  const costPreview = useFeatureFlag("costPreview");
  const { vehicles } = useStorefront();
  const { token } = useAuth();
  const [version, refresh] = useState(0);
  const [hidden, hide] = useState(false);
  const [state, update] = useState<ResumeState | null>(null);
  const box = useRef<HTMLElement>(null);

  useEffect(() => {
    hide(readResumeHidden());
    const reset = () => {
      hide(readResumeHidden());
      update(null);
      refresh((value) => value + 1);
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === "ev.personal" ||
        event.key === "ev.measure" ||
        event.key === RESUME_HIDDEN_KEY ||
        (event.key === "ev.recent" && !event.newValue)
      ) {
        reset();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("ev-preferences", reset);
    window.addEventListener("ev-reset", reset);
    window.addEventListener(GROWTH_READY_EVENT, reset);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("ev-preferences", reset);
      window.removeEventListener("ev-reset", reset);
      window.removeEventListener(GROWTH_READY_EVENT, reset);
    };
  }, []);

  useEffect(() => {
    if (!flag || !allowed("personal") || hidden || readResumeHidden()) return;
    const controller = new AbortController();
    const recent = recordRecent();
    const next: ResumeState = { token, version, slugs: recent.map((item) => item.slug) };
    if (!token || !garage) {
      update(next);
      return () => controller.abort();
    }
    apiFetch<Draft[]>("/me/garage/drafts", { token, signal: controller.signal, timeoutMs: 3000 })
      .then((rows) => {
        if (controller.signal.aborted || !allowed("personal")) return;
        update({
          ...next,
          draft: Array.isArray(rows)
            ? rows.find((row) => row.available && Date.now() - Date.parse(row.updatedAt) < week)
            : undefined,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) update(null);
      });
    return () => controller.abort();
  }, [flag, garage, version, token, hidden]);

  const valid = state?.token === token && state.version === version ? state : null;
  const models = (valid?.slugs ?? []).filter((slug) => vehicles.some((vehicle) => vehicle.slug === slug)).slice(0, 2);
  const draft = valid?.draft;
  const eligible = suggestion(Boolean(valid), Boolean(draft), models);
  const sid = growthSession();
  // Only eligible, measured sessions enter the control/personal experiment.
  const experimentGroup =
    eligible !== "default" && sid ? (parseInt(sid[0], 16) % 2 === 0 ? "control" : "personal") : undefined;
  const kind = experimentGroup === "control" ? "default" : eligible;
  const vehicle = vehicles.find((item) => item.slug === models[0]);

  const [reason, label, href] =
    kind === "draft" && draft
      ? ["Cấu hình đã lưu gần đây", "Tiếp tục cấu hình · " + draft.name, "/configurator?" + buildConfiguratorQuery(draft.selections)]
      : kind === "compare"
        ? ["Hai xe bạn vừa xem", "So sánh hai xe", "/compare?models=" + models.map(encodeURIComponent).join(",")]
        : kind === "recent"
          ? ["Xe bạn vừa xem", "Xem lại " + (vehicle?.name ?? models[0]), "/vehicles/" + encodeURIComponent(models[0])]
          : ["Bắt đầu từ nhu cầu của bạn", "Tìm xe phù hợp", "/recommend"];

  const draftFinanceHref =
    kind === "draft" && draft && costPreview
      ? `/finance?model=${encodeURIComponent(draft.selections.model)}&trimId=${encodeURIComponent(draft.selections.trimId)}#cost`
      : "/finance#cost";
  const secondary =
    kind === "compare"
      ? { label: "Xem lại xe", href: "/vehicles/" + encodeURIComponent(models[0]) }
      : kind === "recent"
        ? { label: "Lái thử", href: "/test-drive?model=" + encodeURIComponent(models[0]) }
        : { label: "So chi phí", href: draftFinanceHref };

  const info = {
    result: kind,
    ...(experimentGroup ? { group: experimentGroup } : {}),
    model: kind === "draft" ? draft?.selections.model : models[0],
  };

  useEffect(() => {
    const element = box.current;
    if (!element || !flag || hidden || !sid || kind === "default" && experimentGroup === undefined && !valid) return;
    if (!window.IntersectionObserver) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer);
        if (entry.intersectionRatio >= 0.5) {
          timer = window.setTimeout(() => {
            const impressionMode = experimentGroup ?? UNGROUPED_IMPRESSION;
            try {
              if (!hasResumeImpression(sid, impressionMode) && growthSession() === sid) {
                track("resume_impression", info);
                recordResumeImpression(sid, impressionMode);
              }
            } catch {
              // Storage unavailable: still render the block, skip the impression marker.
            }
          }, 1000);
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(element);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
    // `kind`, `model`, and `experimentGroup` summarize `info` for this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, href, hidden, flag, experimentGroup, kind, models[0]]);

  if (!flag || hidden) return null;

  return (
    <section
      ref={box}
      aria-label="Tiếp tục hành trình mua xe"
      className="mx-auto flex min-h-32 w-full max-w-7xl flex-wrap items-center justify-between gap-4 bg-slate-50 px-6 py-5 text-slate-900"
    >
      <div>
        <p className="text-sm text-slate-600">{reason}</p>
        <div className="mt-2 flex flex-wrap items-center gap-4 font-semibold">
          <a
            href={href}
            onClick={() => track("resume_click", info)}
            className={`min-h-11 rounded-full bg-slate-950 px-5 py-3 text-white ${FOCUS}`}
          >
            {label}
          </a>
          <a
            onClick={() => track("resume_click", info)}
            href={secondary.href}
            className={`inline-flex min-h-11 items-center text-blue-800 ${FOCUS}`}
          >
            {secondary.label}
          </a>
        </div>
      </div>
      <div className="flex gap-2 text-sm underline">
        {valid && (
          <button
            type="button"
            className={`inline-flex min-h-11 items-center px-2 ${FOCUS}`}
            onClick={() => {
              try {
                localStorage.removeItem("ev.recent");
              } catch {
                // Storage unavailable; still clear the rendered suggestion.
              }
              update(null);
            }}
          >
            Xóa lịch sử xem
          </button>
        )}
        <button
          type="button"
          className={`inline-flex min-h-11 items-center px-2 ${FOCUS}`}
          onClick={() => {
            writeResumeHidden(true);
            hide(true);
          }}
        >
          Ẩn gợi ý
        </button>
      </div>
    </section>
  );
}
