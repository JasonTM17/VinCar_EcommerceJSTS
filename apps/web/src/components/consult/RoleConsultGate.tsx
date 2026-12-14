"use client";

import { useFeatureFlag } from "@/lib/feature-flags";
import { RoleConsultPanel } from "./RoleConsultPanel";

type RoleConsultGateProps = {
  title: string;
  detail: string;
  endpoint: string;
  prompts: string[];
  dealerId?: string | null;
};

/**
 * Renders the buyer/seller consult panel only while RAG_ROLE_CONSULT_ENABLED
 * is on. Unknown flag state renders the panel (server enforces fail-closed).
 */
export function RoleConsultGate(props: RoleConsultGateProps) {
  const enabled = useFeatureFlag("RAG_ROLE_CONSULT_ENABLED");
  if (enabled === false) return null;
  return <RoleConsultPanel {...props} />;
}
