const DEFAULT_API =
  typeof window === "undefined"
    ? (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1")
    : (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1");

const DEFAULT_TIMEOUT_MS = 15000;

export type ApiFetchOptions = RequestInit & {
  token?: string | null;
  timeoutMs?: number;
  /** Next.js fetch extension, passed straight through to fetch: ISR
   * revalidation in seconds (or false to opt out) and cache tags. */
  next?: { revalidate?: number | false; tags?: string[] };
};

export type ApiFetch = <T>(path: string, init?: ApiFetchOptions) => Promise<T>;

export type CreateApiFetchOptions = {
  /** Default per-request timeout in milliseconds; can be overridden per call. */
  timeoutMs?: number;
};

/**
 * Error thrown for non-2xx API responses. `status` is the HTTP status code,
 * `statusText` the response status text and `details` the parsed body (when
 * the body was valid JSON). The message keeps the historical
 * "API <status>: <server message>" shape so callers that match on the prefix
 * (e.g. "API 404") keep working.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly statusText?: string;
  readonly details?: unknown;

  constructor(status: number, statusText: string | undefined, details?: unknown, message?: string) {
    super(message ?? `API ${status}: ${statusText ?? "Request failed"}`);
    this.name = "ApiError";
    this.status = status;
    this.statusText = statusText;
    this.details = details;
  }
}

/** Extracts the human-readable message from a NestJS-style error body. */
function serverMessageFrom(details: unknown): string | undefined {
  if (!details || typeof details !== "object") return undefined;
  const message = (details as { message?: unknown }).message;
  if (typeof message === "string" && message.length > 0) return message;
  if (Array.isArray(message) && message.length > 0 && message.every((item) => typeof item === "string")) {
    return message.join(", ");
  }
  return undefined;
}

/** Reads the response body once and builds an ApiError from it. */
async function toApiError(res: Response): Promise<ApiError> {
  const rawBody = await res.text();
  let details: unknown;
  try {
    details = JSON.parse(rawBody);
  } catch {
    details = undefined;
  }
  const suffix = serverMessageFrom(details) ?? rawBody ?? res.statusText;
  return new ApiError(res.status, res.statusText, details, `API ${res.status}: ${suffix}`);
}

/**
 * Creates the AbortSignal for a single request: it aborts after `timeoutMs`
 * and chains any caller-provided signal so both are respected.
 */
function createRequestSignal(
  timeoutMs: number,
  callerSignal: AbortSignal | null | undefined,
): { signal: AbortSignal; timedOut: () => boolean; cleanup: () => void } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`API timeout after ${timeoutMs}ms`));
  }, timeoutMs);
  // In Node a pending timer would otherwise keep the event loop alive on its own.
  (timer as unknown as { unref?: () => void }).unref?.();
  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason ?? new Error("API request aborted by caller"));
  };
  if (callerSignal) {
    if (callerSignal.aborted) onCallerAbort();
    else callerSignal.addEventListener("abort", onCallerAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    },
  };
}

/**
 * Builds a typed JSON API client. The base URL is injectable so tests can point
 * it at a local stub server instead of the real backend.
 */
export function createApiFetch(baseUrl: string = DEFAULT_API, options: CreateApiFetchOptions = {}): ApiFetch {
  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return async <T>(path: string, init: ApiFetchOptions = {}): Promise<T> => {
    const { token, timeoutMs, next, ...requestInit } = init;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...((requestInit.headers as Record<string, string>) ?? {}),
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const effectiveTimeoutMs = timeoutMs ?? defaultTimeoutMs;
    const { signal, timedOut, cleanup } = createRequestSignal(effectiveTimeoutMs, requestInit.signal);
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        ...requestInit,
        next,
        headers,
        signal,
      });
      if (!res.ok) throw await toApiError(res);
      if (res.status === 204 || res.headers.get("content-length") === "0") {
        return undefined as T;
      }
      return (await res.json()) as T;
    } catch (err) {
      if (timedOut()) throw new Error(`API timeout after ${effectiveTimeoutMs}ms`);
      throw err;
    } finally {
      cleanup();
    }
  };
}

export const apiFetch = createApiFetch();

// Core API entity types
export type ExteriorColor = {
  id: string;
  name: string;
  hex: string;
  surchargeVnd: string;
  imageUrl?: string | null;
};

export type TrimOption = {
  id: string;
  name: string;
  priceVnd: string;
  category?: string;
  description?: string | null;
  imageUrl?: string | null;
};

export type AccessoryCatalogItem = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceVnd: string;
};

export type AccessoryTrimGroup = {
  id: string;
  name: string;
  accessories: AccessoryCatalogItem[];
};

export type AccessoryModelGroup = {
  model: {
    slug: string;
    name: string;
  };
  trims: AccessoryTrimGroup[];
};

export type AccessoriesCatalogResponse = {
  data: AccessoryModelGroup[];
};

export type BatteryMode = "PURCHASE" | "RENTAL";

export type BatteryRentalPlan = {
  id: string;
  code: string;
  name: string;
  monthlyFeeVnd: string;
  batteryValueVnd: string;
  minRangeKm: number | null;
  maxRangeKm: number | null;
  status?: string;
};

export type BatteryRentalBreakdown = {
  planCode: string;
  planName: string;
  monthlyFeeVnd: string;
  deductedVnd: string;
};

export type VehicleTrim = {
  id: string;
  name: string;
  basePriceVnd: string;
  rangeKm: number;
  batteryKwh?: string | null;
  powerHp?: number | null;
  accelLabel?: string | null;
  colors: ExteriorColor[];
  options: TrimOption[];
};

export type VehicleGalleryImage = { src: string; label: string };
export type VehicleSpecGroup = { title: string; rows: { label: string; value: string }[] };

export type Vehicle = {
  id: string;
  name: string;
  slug: string;
  category: string;
  seats: number;
  powertrain: string;
  brand: { name: string };
  status?: string;
  segment?: string | null;
  bodyStyle?: string | null;
  cardImage?: string | null;
  heroImage?: string | null;
  gallery?: VehicleGalleryImage[] | null;
  specGroups?: VehicleSpecGroup[] | null;
  listing?: { popular?: boolean; fresh?: boolean; offer?: boolean } | null;
  trims: VehicleTrim[];
};

export type RecommendationReasonCode =
  | "WITHIN_BASE_PRICE_BUDGET"
  | "MEETS_MINIMUM_RANGE"
  | "MEETS_MINIMUM_SEATS"
  | "MATCHES_VEHICLE_TYPE"
  | "MATCHES_POWERTRAIN";

export type VehicleRecommendation = {
  vehicleId: string;
  slug: string;
  name: string;
  brandName: string;
  category: string;
  seats: number;
  powertrain: string;
  /** Preferred trim id exposed directly for new clients; `trim.id` stays for backward compatibility. */
  trimId?: string;
  trim: {
    id: string;
    name: string;
    basePriceVnd: string;
    rangeKm: number;
  };
  reasonCodes: RecommendationReasonCode[];
};

export type VehicleRecommendationResponse = {
  recommendations: VehicleRecommendation[];
};
