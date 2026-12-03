export type PublicBannerRow = {
  status: string;
  placement: string;
  priority: number;
  startsAt: Date | null;
  endsAt: Date | null;
};

/**
 * Public storefront list: ACTIVE banners for one placement whose optional
 * window contains `now`, highest priority first. Hidden and out-of-window
 * rows are omitted. `endsAt` is exclusive, matching the previous query.
 */
export function selectPublicBanners<T extends PublicBannerRow>(rows: readonly T[], placement: string, now: Date): T[] {
  const nowMs = now.getTime();
  return rows
    .filter((row) => {
      if (row.status !== 'ACTIVE' || row.placement !== placement) return false;
      if (row.startsAt !== null && row.startsAt.getTime() > nowMs) return false;
      if (row.endsAt !== null && row.endsAt.getTime() <= nowMs) return false;
      return true;
    })
    .sort((left, right) => right.priority - left.priority);
}
