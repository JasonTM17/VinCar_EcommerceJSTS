"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { storeCampaignCode } from "@/lib/campaign-attribution";

/**
 * Captures utm_campaign/campaign on every query-string change, including
 * in-place client navigations to the same pathname (e.g. /?utm_campaign=X).
 * Rendered inside a Suspense boundary by the storefront layout.
 */
export function CampaignCapture() {
  const searchParams = useSearchParams();
  useEffect(() => {
    const code = searchParams.get("utm_campaign") || searchParams.get("campaign");
    storeCampaignCode(code);
  }, [searchParams]);
  return null;
}
