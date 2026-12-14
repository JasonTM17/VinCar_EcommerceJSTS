"use client";

import { useFeatureFlag } from "@/lib/feature-flags";
import { ChatWidget } from "./ChatWidget";

/**
 * Mounts the storefront chatbot only while the RAG_CHAT_ENABLED flag is on.
 * While the flag state is unknown (loading/failed) the widget still renders —
 * the API answers fail-closed with the deterministic rule-based reply anyway,
 * so a flags-endpoint hiccup must never remove the chatbot from the page.
 */
export function ChatWidgetGate() {
  const enabled = useFeatureFlag("RAG_CHAT_ENABLED");
  if (enabled === false) return null;
  return <ChatWidget />;
}
