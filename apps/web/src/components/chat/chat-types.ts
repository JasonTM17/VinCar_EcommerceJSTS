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

/** Keeps only well-formed vehicle cards; legacy slug strings are dropped. */
export function normalizeHistoryVehicles(raw: unknown): ChatVehicle[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ChatVehicle =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as ChatVehicle).id === "string" &&
      typeof (item as ChatVehicle).slug === "string" &&
      typeof (item as ChatVehicle).name === "string" &&
      typeof (item as ChatVehicle).href === "string",
  );
}

export function formatVnd(value: string | null): string {
  return value ? `${Number(value).toLocaleString("vi-VN")} ₫` : "Đang cập nhật";
}
