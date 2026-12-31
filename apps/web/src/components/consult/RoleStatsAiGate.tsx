"use client";

import { useFeatureFlag } from "@/lib/feature-flags";
import { RoleStatsAiPanel, type RoleStatsAiPanelProps } from "./RoleStatsAiPanel";

/**
 * Renders the statistics AI panel only while RAG_ROLE_CONSULT_ENABLED is not
 * explicitly off. Unknown flag state renders the panel and the API enforces
 * the flag fail-closed, matching RoleConsultGate.
 */
export function RoleStatsAiGate(props: RoleStatsAiPanelProps) {
  const enabled = useFeatureFlag("RAG_ROLE_CONSULT_ENABLED");
  if (enabled === false) return null;
  return <RoleStatsAiPanel {...props} />;
}
