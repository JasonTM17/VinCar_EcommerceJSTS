"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStorefront } from "@/components/storefront/storefront-context";
import { isShowroomVehicle } from "@/lib/car-assets";
import { allowed, GROWTH_READY_EVENT, track } from "@/lib/growth-events";
import {
  clearFinderAnswers,
  finderStep,
  loadFinderAnswers,
  sanitizeFinderAnswers,
  saveFinderAnswers,
} from "@/lib/finder-state";

export type Answers = Record<string, string | number>;

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

export function GuidedFinder({ busy, submit }: { busy: boolean; submit: (answers: Answers, start: number) => void }) {
  const { vehicles, vehiclesStatus } = useStorefront();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const startedAt = useRef(0);
  const started = useRef(false);
  const moved = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const categories = useMemo(
    () =>
      [
        ...new Set(
          vehicles
            .filter((vehicle) => isShowroomVehicle(vehicle.slug))
            .map((vehicle) => vehicle.category),
        ),
      ].filter((value): value is string => typeof value === "string" && value.length > 0),
    [vehicles],
  );
  const restoredRef = useRef(false);

  // Finder answers are personalization data: restore and persist only with
  // explicit personal consent, and drop them when that consent is withdrawn.
  useEffect(() => {
    if (restoredRef.current) return;
    if (!allowed("personal")) {
      restoredRef.current = true;
      return;
    }
    if (vehiclesStatus === "loading") return;
    restoredRef.current = true;
    const restored = loadFinderAnswers();
    if (restored.category && !categories.includes(String(restored.category))) delete restored.category;
    if (!Object.keys(restored).length) return;
    setAnswers(restored);
    setIndex(finderStep(restored));
  }, [categories, vehiclesStatus]);

  useEffect(() => {
    const onPreferences = () => {
      if (!allowed("personal")) clearFinderAnswers();
    };
    window.addEventListener("ev-preferences", onPreferences);
    return () => window.removeEventListener("ev-preferences", onPreferences);
  }, []);

  useEffect(() => {
    const begin = () => {
      if (started.current || !allowed("measure")) return;
      if (!track("finder_start", { result: "guided" })) return;
      started.current = true;
      startedAt.current = Date.now();
    };
    begin();
    window.addEventListener(GROWTH_READY_EVENT, begin);
    window.addEventListener("ev-preferences", begin);
    return () => {
      window.removeEventListener(GROWTH_READY_EVENT, begin);
      window.removeEventListener("ev-preferences", begin);
    };
  }, []);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    headingRef.current?.focus();
  }, [index]);

  const questions: Array<[string, string, Array<string | number>]> = [
    ["maxBudgetVnd", "Giá xe tối đa trước phí?", [300, 500, 700, 1000, 1500, 2000].map((amount) => amount * 1_000_000)],
    ["minSeats", "Bạn cần ít nhất bao nhiêu chỗ?", [4, 5, 6, 7]],
    ["minRangeKm", "Tầm hoạt động tối thiểu sau mỗi lần sạc?", [200, 300, 400, 500, 600]],
    ["category", "Bạn thích kiểu xe nào?", categories],
  ];
  const [key, label, choices] = questions[index];

  function select(value?: string | number) {
    if (!startedAt.current) startedAt.current = Date.now();
    const next = { ...answers };
    if (value === undefined) delete next[key];
    else next[key] = value;
    const cleaned = allowed("personal") ? saveFinderAnswers(next) : sanitizeFinderAnswers(next);
    setAnswers(cleaned);
    track("finder_step", { position: index + 1 });
    if (index < 3) {
      moved.current = true;
      setIndex(index + 1);
      return;
    }
    if (Object.keys(cleaned).length) {
      submit(cleaned, startedAt.current);
    } else {
      location.assign("/vehicles");
    }
  }

  function reset() {
    clearFinderAnswers();
    setAnswers({});
    setIndex(0);
    moved.current = true;
    startedAt.current = Date.now();
    track("finder_start", { result: "guided" });
  }

  return (
    <section
      id="guided-finder"
      aria-label="Tìm xe nhanh bằng 4 câu hỏi"
      className="mt-6 rounded-3xl bg-slate-950 p-6 text-left text-white scroll-mt-24"
    >
      <p className="text-sm text-slate-300" aria-live="polite">
        Chọn nhanh · Câu {index + 1}/4
      </p>
      <h2 ref={headingRef} tabIndex={-1} className="my-4 text-xl font-bold outline-none">
        {label}
      </h2>
      {index === 3 && vehiclesStatus === "loading" && (
        <p role="status" className="mb-3 text-sm text-slate-300">
          Đang tải danh mục kiểu xe...
        </p>
      )}
      {index === 3 && vehiclesStatus === "error" && (
        <p role="alert" className="mb-3 text-sm text-amber-200">
          Không tải được danh mục kiểu xe. Bạn có thể bỏ qua câu này hoặc thử lại sau.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {choices.map((choice) => (
          <button
            type="button"
            disabled={busy}
            aria-pressed={answers[key] === choice}
            key={choice}
            onClick={() => select(choice)}
            className={`min-h-11 rounded-full bg-white px-5 py-3 text-slate-900 aria-pressed:bg-sky-200 disabled:opacity-50 ${FOCUS}`}
          >
            {index === 0 ? Number(choice) / 1_000_000 + " triệu" : index === 1 ? choice + " chỗ" : index === 2 ? choice + " km" : choice}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-5 text-sm underline">
        <button
          type="button"
          disabled={busy || !index}
          className={`inline-flex min-h-11 items-center disabled:opacity-40 ${FOCUS}`}
          onClick={() => {
            moved.current = true;
            setIndex(index - 1);
          }}
        >
          Quay lại
        </button>
        <button
          type="button"
          disabled={busy}
          className={`inline-flex min-h-11 items-center ${FOCUS}`}
          onClick={() => select()}
        >
          {index === 3 ? "Không yêu cầu kiểu xe" : "Bỏ qua"}
        </button>
        <button type="button" disabled={busy} className={`inline-flex min-h-11 items-center ${FOCUS}`} onClick={reset}>
          Đặt lại
        </button>
      </div>
    </section>
  );
}
