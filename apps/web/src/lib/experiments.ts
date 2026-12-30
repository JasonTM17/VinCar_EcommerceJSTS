import {
  EXPERIMENT_MARKS_KEY,
  growthSession,
  track,
} from "./growth-events.ts";

export type ExperimentName = "home_resume" | "pdp_cta" | "voucher_offer";
export type ServedExperiment = "pdp_cta" | "voucher_offer";
export type ExperimentArm = "control" | "variant";

export const EXPERIMENT_EVENT_KINDS: Record<
  ServedExperiment,
  { impression: string; click: string }
> = {
  pdp_cta: { impression: "pdp_cta_impression", click: "pdp_cta_click" },
  voucher_offer: {
    impression: "voucher_offer_impression",
    click: "voucher_offer_click",
  },
};

export type ExperimentAssignment = {
  experiment: ServedExperiment;
  group: ExperimentArm;
  /** True only when measurement consent + a growth session allow tracking. */
  tracking: boolean;
};

/**
 * Deterministic 50/50 arm from the first hex nibble of the growth session id.
 * The same session always sees the same arm; no random coin flip per render.
 */
export function deterministicArm(sessionId: string | null | undefined): ExperimentArm {
  if (!sessionId) return "control";
  const nibble = parseInt(sessionId[0] ?? "", 16);
  if (!Number.isFinite(nibble)) return "control";
  return nibble % 2 === 0 ? "control" : "variant";
}

/** Control (no tracking) unless a consented, measured growth session exists. */
export function assignmentFor(experiment: ServedExperiment): ExperimentAssignment {
  const sid = growthSession();
  if (!sid) return { experiment, group: "control", tracking: false };
  return { experiment, group: deterministicArm(sid), tracking: true };
}

type ImpressionMark = { sid: string; groups: string[] };
type ImpressionMarks = Partial<Record<ServedExperiment, ImpressionMark>>;

function readMarks(): ImpressionMarks {
  try {
    const raw = sessionStorage.getItem(EXPERIMENT_MARKS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const marks: ImpressionMarks = {};
    for (const experiment of ["pdp_cta", "voucher_offer"] as const) {
      const value = (parsed as Record<string, unknown>)[experiment];
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const { sid, groups } = value as { sid?: unknown; groups?: unknown };
      if (typeof sid !== "string" || !Array.isArray(groups)) continue;
      const cleanGroups = groups.filter(
        (group): group is ExperimentArm => group === "control" || group === "variant",
      );
      marks[experiment] = { sid, groups: cleanGroups };
    }
    return marks;
  } catch {
    return {};
  }
}

function writeMarks(marks: ImpressionMarks): void {
  try {
    sessionStorage.setItem(EXPERIMENT_MARKS_KEY, JSON.stringify(marks));
  } catch {
    // Storage unavailable: the impression still sends, only dedupe memory is lost.
  }
}

/** True when this session/arm already sent the experiment's impression. */
export function hasExperimentImpression(
  experiment: ServedExperiment,
  sid: string,
  group: ExperimentArm,
): boolean {
  const mark = readMarks()[experiment];
  return mark?.sid === sid && mark.groups.includes(group);
}

/**
 * Track an experiment impression at most once per session/arm. Returns false
 * when measurement consent/session is absent, the arm does not match the
 * session's deterministic arm, or the impression was already recorded.
 */
export function trackExperimentImpression(
  experiment: ServedExperiment,
  group: ExperimentArm,
  info: Record<string, unknown> = {},
): boolean {
  const sid = growthSession();
  if (!sid || deterministicArm(sid) !== group) return false;
  if (hasExperimentImpression(experiment, sid, group)) return false;
  const sent = track(EXPERIMENT_EVENT_KINDS[experiment].impression, { ...info, group });
  if (!sent) return false;
  const marks = readMarks();
  const current = marks[experiment];
  const groups =
    current?.sid === sid ? [...new Set([...current.groups, group])] : [group];
  marks[experiment] = { sid, groups };
  writeMarks(marks);
  return true;
}

/** Track an experiment click for the arm the visitor actually saw. */
export function trackExperimentClick(
  experiment: ServedExperiment,
  group: ExperimentArm,
  info: Record<string, unknown> = {},
): boolean {
  const sid = growthSession();
  if (!sid || deterministicArm(sid) !== group) return false;
  return track(EXPERIMENT_EVENT_KINDS[experiment].click, { ...info, group });
}
