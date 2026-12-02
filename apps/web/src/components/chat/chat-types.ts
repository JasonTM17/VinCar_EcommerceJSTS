import { getDisplayVehicleName } from "@/lib/car-assets";

export type ChatAction = { label: string; href: string; type?: "primary" | "secondary" | "external" };

export type ChatCitation = {
  sourceType: string;
  sourceKey: string;
  title: string;
  href: string | null;
};

export type ChatVehicle = {
  id: string;
  slug: string;
  name: string;
  category: string;
  seats: number;
  powertrain: string;
  priceFromVnd: string | null;
  rangeUpToKm: number | null;
  href: string;
};

export type ChatMessageView = {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  createdAt?: string;
  actions?: ChatAction[];
  vehicles?: ChatVehicle[];
  citations?: ChatCitation[];
  pending?: boolean;
};

export type ChatMessageResponse = {
  sessionId: string;
  message: { id: string; role: "ASSISTANT"; content: string; createdAt: string };
  suggestions: string[];
  actions: ChatAction[];
  vehicles?: ChatVehicle[];
  citations?: ChatCitation[];
};

export type ChatHistoryResponse = {
  sessionId: string;
  messages: Array<{
    id: string;
    role: "USER" | "ASSISTANT";
    content: string;
    createdAt: string;
    metadata?: {
      actions?: ChatAction[];
      citations?: ChatCitation[];
      /** Full cards on new messages; legacy sessions stored bare slugs. */
      vehicles?: Array<ChatVehicle | string>;
    } | null;
  }>;
};

/**
 * Keeps well-formed vehicle cards; legacy sessions stored bare slugs, which
 * become minimal link cards (price/range unknown, shown as "Đang cập nhật").
 */
export function normalizeHistoryVehicles(raw: unknown): ChatVehicle[] {
  if (!Array.isArray(raw)) return [];
  const cards: ChatVehicle[] = [];
  for (const item of raw) {
    if (typeof item === "string" && /^[a-z0-9-]+$/i.test(item)) {
      cards.push({
        id: `legacy-${item}`,
        slug: item,
        name: getDisplayVehicleName(item, item),
        category: "",
        seats: 0,
        powertrain: "",
        priceFromVnd: null,
        rangeUpToKm: null,
        href: `/vehicles/${item}`,
      });
      continue;
    }
    if (
      typeof item === "object" &&
      item !== null &&
      typeof (item as ChatVehicle).id === "string" &&
      typeof (item as ChatVehicle).slug === "string" &&
      typeof (item as ChatVehicle).name === "string" &&
      typeof (item as ChatVehicle).href === "string"
    ) {
      cards.push(item as ChatVehicle);
    }
  }
  return cards;
}

/** Prices are BigInt VND strings; format them without a float round-trip. */
export function formatVnd(value: string | null): string {
  if (!value) return "Đang cập nhật";
  try {
    return `${BigInt(value).toLocaleString("vi-VN")} ₫`;
  } catch {
    return `${Number(value).toLocaleString("vi-VN")} ₫`;
  }
}
