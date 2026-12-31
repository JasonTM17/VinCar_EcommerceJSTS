/**
 * In-process signal of real API traffic. The embedded maintenance loop uses it
 * to avoid querying the database when only platform health probes are hitting
 * the process: Neon's free compute scales to zero after 5 minutes without a
 * query, so an always-running web process must not run DB heartbeats while it
 * is idle. Any real route (storefront, admin, auth, webhooks) refreshes the
 * timestamp; health endpoints are deliberately excluded.
 *
 * The default idle-skip window (120s) leaves a comfortable margin below
 * Neon's 300s scale-to-zero timeout while keeping maintenance responsive during
 * active demos (ticks still run every 60s whenever traffic is recent).
 */
export const DEFAULT_MAINTENANCE_IDLE_SKIP_MS = 120_000;
const MIN_IDLE_SKIP_MS = 60_000;
const MAX_IDLE_SKIP_MS = 3_600_000;

let lastTrafficAt = 0;

export function markRequestActivity(now: number = Date.now()): void {
  lastTrafficAt = now;
}

export function resetRequestActivityForTests(): void {
  lastTrafficAt = 0;
}

export function requestActivityIdleSkipMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.MAINTENANCE_IDLE_SKIP_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MAINTENANCE_IDLE_SKIP_MS;
  return Math.min(MAX_IDLE_SKIP_MS, Math.max(MIN_IDLE_SKIP_MS, Math.floor(raw)));
}

/** True when there has been no real traffic for the configured idle window. */
export function isMaintenanceIdle(
  now: number = Date.now(),
  idleMs: number = requestActivityIdleSkipMs(),
): boolean {
  if (lastTrafficAt === 0) return true;
  return now - lastTrafficAt >= idleMs;
}
