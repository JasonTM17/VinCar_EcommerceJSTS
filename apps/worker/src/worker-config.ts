export const DEFAULT_OUTBOX_POLL_MS = 15_000;
export const MIN_OUTBOX_POLL_MS = 1_000;
export const MAX_OUTBOX_POLL_MS = 300_000;
export const DEFAULT_INVENTORY_SWEEP_MS = 60_000;
export const MIN_INVENTORY_SWEEP_MS = 15_000;
export const MAX_INVENTORY_SWEEP_MS = 300_000;
export const DEFAULT_WORKER_CONNECTION_LIMIT = 5;

export function clampOutboxPollMs(raw: string | undefined): number {
  const trimmed = (raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) return DEFAULT_OUTBOX_POLL_MS;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return DEFAULT_OUTBOX_POLL_MS;
  return Math.max(MIN_OUTBOX_POLL_MS, Math.min(MAX_OUTBOX_POLL_MS, parsed));
}

export function clampInventorySweepMs(raw: string | undefined): number {
  const trimmed = (raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) return DEFAULT_INVENTORY_SWEEP_MS;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1) return DEFAULT_INVENTORY_SWEEP_MS;
  return Math.max(MIN_INVENTORY_SWEEP_MS, Math.min(MAX_INVENTORY_SWEEP_MS, parsed));
}

export function withWorkerConnectionLimit(
  databaseUrl: string | undefined,
  configuredLimit: string | undefined = process.env.PRISMA_CONNECTION_LIMIT,
): string | undefined {
  if (!databaseUrl) return undefined;
  const [base, rawQuery = ''] = databaseUrl.split('?', 2);
  const params = new URLSearchParams(rawQuery);
  if (params.has('connection_limit')) return databaseUrl;
  const requested = (configuredLimit ?? '').trim();
  const limit = /^[1-9]\d*$/.test(requested) ? requested : String(DEFAULT_WORKER_CONNECTION_LIMIT);
  params.set('connection_limit', limit);
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export interface WorkerRunnerOptions {
  intervalMs: number;
  jitterMs: number;
  onTick: () => Promise<void>;
  onError: (error: unknown) => void;
  drainTimeoutMs?: number;
}

export function createWorkerRunner(options: WorkerRunnerOptions) {
  let stopping = false;
  let timer: NodeJS.Timeout | undefined;
  let activeTick: Promise<void> | null = null;
  const drainTimeoutMs = options.drainTimeoutMs ?? 15_000;

  async function tick(): Promise<void> {
    if (activeTick) return;
    const promise = (async () => {
      try {
        await options.onTick();
      } catch (error) {
        options.onError(error);
      } finally {
        activeTick = null;
      }
    })();
    activeTick = promise;
    await promise;
  }

  function scheduleNext() {
    if (stopping) return;
    const delay = options.intervalMs + Math.floor(Math.random() * options.jitterMs);
    timer = setTimeout(() => void run(), delay);
  }

  async function run(): Promise<void> {
    if (stopping) return;
    await tick();
    scheduleNext();
  }

  async function stop(): Promise<void> {
    stopping = true;
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (activeTick) {
      let drainTimer: NodeJS.Timeout | undefined;
      await Promise.race([
        activeTick,
        new Promise<void>((resolve) => {
          drainTimer = setTimeout(resolve, drainTimeoutMs);
          drainTimer.unref?.();
        }),
      ]).finally(() => {
        if (drainTimer) clearTimeout(drainTimer);
      });
    }
  }

  return {
    run,
    tick,
    stop,
    isInFlight: () => activeTick !== null,
  };
}
