/**
 * Shareable configuration links for the Lạc Việt EV configurator.
 *
 * The customer's selection is encoded as plain readable query params — no
 * base64 blobs, no prices, no personal data. Prices always come back from
 * the server; the URL only carries catalog identifiers:
 *
 *   /configurator?model=lv-5-suv&trim=<trimId>&color=<colorId>&options=<id,id>&battery=rent&plan=THUEPIN-MO-RONG
 *
 * - `model`   vehicle slug (kebab-case)
 * - `trim`    trim id — canonical; the legacy `trimId` param is still read
 *             so existing deep links keep working
 * - `color`   exterior color id
 * - `options` comma-separated option ids, deduplicated
 * - `battery` only emitted as `rent`; purchase is the default and is omitted
 * - `plan`    battery-rental plan key — the human-readable plan code when
 *             the server provides one, the plan id otherwise
 *
 * Everything here is fail-safe: parsing never throws, and any value that is
 * missing, malformed or unknown is silently dropped so a hand-edited or
 * truncated link can never crash the configurator.
 */

/** Ids are server identifiers or plan codes: alphanumeric with `-`/`_`, never whitespace or query noise. */
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** Vehicle slugs are lowercase kebab-case. */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Never encode an unbounded option list — a shared link stays short and a hostile one stays harmless. */
const MAX_OPTION_IDS = 24;

export type ConfiguratorShareState = {
  model: string;
  trimId: string;
  colorId?: string | null;
  optionIds?: readonly string[];
  batteryMode?: "PURCHASE" | "RENTAL";
  /** Rental plan key for the URL — prefer the readable plan code, fall back to the plan id. */
  rentalPlanKey?: string | null;
  province?: string | null;
};

export type ParsedConfiguratorLink = {
  model: string | null;
  trimId: string | null;
  colorId: string | null;
  optionIds: string[];
  batteryRental: boolean;
  planKey: string | null;
  province?: string;
};

function cleanIdList(raw: string): string[] {
  const ids: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!ID_PATTERN.test(id) || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= MAX_OPTION_IDS) break;
  }
  return ids;
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Builds the canonical query string (no leading `?`) for one configuration state. */
export function buildConfiguratorQuery(state: ConfiguratorShareState): string {
  const params = new URLSearchParams();
  const model = asTrimmedString(state.model);
  const trimId = asTrimmedString(state.trimId);
  if (SLUG_PATTERN.test(model)) params.set("model", model);
  if (ID_PATTERN.test(trimId)) params.set("trim", trimId);
  const colorId = asTrimmedString(state.colorId);
  if (colorId && ID_PATTERN.test(colorId)) params.set("color", colorId);
  const optionIds = (state.optionIds ?? []).map(asTrimmedString).filter((id) => ID_PATTERN.test(id));
  const uniqueOptionIds = [...new Set(optionIds)].slice(0, MAX_OPTION_IDS);
  if (uniqueOptionIds.length > 0) params.set("options", uniqueOptionIds.join(","));
  if (state.batteryMode === "RENTAL") {
    params.set("battery", "rent");
    const planKey = asTrimmedString(state.rentalPlanKey);
    if (planKey && ID_PATTERN.test(planKey)) params.set("plan", planKey);
  }
  const province = asTrimmedString(state.province);
  if (province && province !== "Ho Chi Minh" && /^[A-Za-z0-9 ]{2,40}$/.test(province)) {
    params.set("province", province);
  }
  return params.toString();
}

/**
 * Parses configurator search params into a sanitized shape. Accepts the
 * page's typed `searchParams` object; non-string and malformed values are
 * dropped. The canonical `trim` param wins over the legacy `trimId`.
 */
export function parseConfiguratorLink(input: Record<string, string | undefined> | null | undefined): ParsedConfiguratorLink {
  const source = input ?? {};
  const model = asTrimmedString(source.model);
  const trimCanonical = asTrimmedString(source.trim);
  const trimLegacy = asTrimmedString(source.trimId);
  const trimRaw = ID_PATTERN.test(trimCanonical) ? trimCanonical : trimLegacy;
  const colorRaw = asTrimmedString(source.color);
  const planRaw = asTrimmedString(source.plan);
  const provinceRaw = asTrimmedString(source.province);
  const validProvince = /^[A-Za-z0-9 ]{2,40}$/.test(provinceRaw) ? provinceRaw : undefined;
  return {
    model: SLUG_PATTERN.test(model) ? model : null,
    trimId: ID_PATTERN.test(trimRaw) ? trimRaw : null,
    colorId: ID_PATTERN.test(colorRaw) ? colorRaw : null,
    optionIds: cleanIdList(asTrimmedString(source.options)),
    batteryRental: asTrimmedString(source.battery).toLowerCase() === "rent",
    planKey: ID_PATTERN.test(planRaw) ? planRaw : null,
    ...(validProvince ? { province: validProvince } : {}),
  };
}
