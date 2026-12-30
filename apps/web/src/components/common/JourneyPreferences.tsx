"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useStorefront } from "@/components/storefront/storefront-context";
import { useFeatureFlag } from "@/lib/feature-flags";
import {
  allowed,
  choose,
  clearJourney,
  enableMeasurement,
  growthSession,
  track,
} from "@/lib/growth-events";
import { recordRecent } from "@/lib/home-resume";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export function JourneyPreferences() {
  const path = usePathname();
  const measure = useFeatureFlag("growthEvents");
  const personal = useFeatureFlag("homeResume");
  const { vehicles, vehiclesStatus } = useStorefront();
  const [version, refresh] = useState(0);
  const lastTrackedKey = useRef("");
  const lastRecordedPath = useRef("");

  useEffect(() => {
    enableMeasurement(measure === true);
  }, [measure]);

  useEffect(() => {
    const change = () => refresh((value) => value + 1);
    function onStorage(event: StorageEvent) {
      if (event.key === null || event.key === STORAGE_KEYS.token) {
        // Another tab logged in/out or switched account: never carry a session/history across identities.
        clearJourney();
      }
      if (event.key === "ev.measure" && !allowed("measure")) {
        // Storage is shared, so this tab's consent is withdrawn too; remove in-memory id as well.
        clearJourney();
      }
      change();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("ev-preferences", change);
    window.addEventListener("ev-reset", change);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("ev-preferences", change);
      window.removeEventListener("ev-reset", change);
    };
  }, []);

  useEffect(() => {
    if (measure !== true) return;

    const modelFromPath = path.match(/^\/vehicles\/([^/]+)$/)?.[1];
    let kind = "session_start";
    let info: Record<string, unknown> = {};
    if (modelFromPath) {
      // Only a published catalog model can be viewed; a missing/invalid URL or
      // failed catalog read must never enter personal-history storage.
      if (vehiclesStatus !== "ready" || !vehicles.some((vehicle) => vehicle.slug === modelFromPath)) return;
      kind = "vehicle_view";
      info = { model: modelFromPath };
    } else if (path === "/test-drive") {
      const requested = new URLSearchParams(window.location.search).get("model") || undefined;
      kind = "test_drive_start";
      info = { model: requested };
    }

    if (!allowed("personal")) lastRecordedPath.current = "";
    if (kind === "vehicle_view") {
      if (personal === true && allowed("personal") && lastRecordedPath.current !== path && modelFromPath) {
        recordRecent(modelFromPath);
        lastRecordedPath.current = path;
      }
    } else {
      lastRecordedPath.current = "";
    }

    const currentKey = `${kind}|${path}|${String(info.model ?? "")}|${growthSession() ?? "new"}`;
    if (lastTrackedKey.current === currentKey) return;
    if (!track(kind, info)) return;
    lastTrackedKey.current = `${kind}|${path}|${String(info.model ?? "")}|${growthSession() ?? "new"}`;
  }, [measure, personal, path, version, vehicles, vehiclesStatus]);

  if (measure !== true && personal !== true) return null;

  return (
    <details className="mx-auto max-w-6xl p-4 text-sm text-slate-700">
      <summary className="cursor-pointer font-semibold">Quyền riêng tư và trải nghiệm mua xe</summary>
      <p className="my-2">Tùy chọn trên thiết bị này. Bạn có thể thay đổi bất kỳ lúc nào.</p>
      {measure === true && (
        <label className="block py-2">
          <input type="checkbox" checked={allowed("measure")} onChange={(event) => choose("measure", event.target.checked)} />{" "}
          Cho phép đo nguồn truy cập, tương tác và chuyển đổi trong 90 ngày.
        </label>
      )}
      {personal === true && (
        <label className="block py-2">
          <input
            type="checkbox"
            checked={allowed("personal")}
            onChange={(event) => choose("personal", event.target.checked)}
          />{" "}
          Gợi ý từ 5 xe đã xem và cấu hình gần đây trong 7 ngày.
        </label>
      )}
    </details>
  );
}
