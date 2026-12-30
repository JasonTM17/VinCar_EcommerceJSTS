"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useFeatureFlag } from "@/lib/feature-flags";
import { apiFetch, type ApiError } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatVND } from "@/lib/formatters";
import { track } from "@/lib/growth-events";
import { buildConfiguratorQuery, type ConfiguratorShareState } from "@/lib/configurator-share";
import {
  normalizePriceWatches,
  partitionPriceWatches,
  priceAlertEmailEnabled,
  watchPauseReasonVi,
  type GaragePriceWatch,
} from "@/lib/lifecycle-ui";

export type Draft = {
  id: string;
  name: string;
  selections: ConfiguratorShareState & { loan?: { months: number; downPercent: number } };
  available: boolean;
  reason?: string | null;
  version: number;
  updatedAt: string;
  basePriceVnd?: string;
};
type Watch = GaragePriceWatch;
type WatchPutResult = { id: string; already?: boolean };

const DRAFTS_PATH = "/me/garage/drafts";
const WATCHES_PATH = "/me/price-watches";
const REASON_TEXT: Record<string, string> = {
  INVALID: "Cấu hình đã lưu không còn hợp lệ.",
  TRIM_UNAVAILABLE: "Phiên bản xe không còn trong danh mục. Hãy chọn lại xe.",
  MODEL_UNAVAILABLE: "Mẫu xe đã ngừng bán. Hãy chọn lại xe.",
  COLOR_UNAVAILABLE: "Màu đã chọn không còn khả dụng. Hãy mở cấu hình để chọn màu khác.",
  OPTION_UNAVAILABLE: "Một tùy chọn/phụ kiện đã không còn. Hãy mở cấu hình để chọn lại.",
  RENTAL_PLAN_UNAVAILABLE: "Gói thuê pin đã chọn không còn áp dụng cho phiên bản này. Hãy chọn lại gói.",
};
const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

function unavailableCopy(reason: string | null | undefined) {
  return REASON_TEXT[reason ?? "INVALID"] ?? REASON_TEXT.INVALID;
}

function editLink(draft: Draft) {
  const { reason, selections } = draft;
  if (reason === "COLOR_UNAVAILABLE" || reason === "OPTION_UNAVAILABLE" || reason === "RENTAL_PLAN_UNAVAILABLE") {
    // Keep the same model+trim; the customer chooses the replacement colour,
    // option or plan explicitly rather than silently switching trim version.
    return "/configurator?" + buildConfiguratorQuery({ model: selections.model, trimId: selections.trimId });
  }
  if (reason === "MODEL_UNAVAILABLE" || reason === "TRIM_UNAVAILABLE" || reason === "INVALID") {
    return "/vehicles";
  }
  return "/configurator?" + buildConfiguratorQuery(selections);
}

export function GarageActions({
  selection,
  title,
  detail = false,
  returnTo,
}: {
  selection: ConfiguratorShareState;
  title: string;
  detail?: boolean;
  returnTo?: string;
}) {
  const { token } = useAuth();
  const save = useFeatureFlag("garageDrafts");
  const alert = useFeatureFlag("priceAlerts");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [loan, setLoan] = useState(false);
  const [months, setMonths] = useState(60);
  const [downPercent, setDownPercent] = useState(30);
  const { model, trimId } = selection;

  if (!trimId || ((!save || detail) && !alert)) return null;

  function goToLogin() {
    const next = returnTo ?? "/configurator?" + buildConfiguratorQuery(selection);
    location.assign("/login?next=" + encodeURIComponent(next));
  }

  async function saveDraft() {
    if (!token) {
      goToLogin();
      return;
    }
    const defaultName = (title || "Cấu hình").slice(0, 60);
    const raw = window.prompt("Tên cấu hình", defaultName);
    if (raw === null) return;
    const name = raw.trim();
    if (!name || name.length > 60) {
      setNote("Tên cấu hình cần từ 1 đến 60 ký tự.");
      return;
    }
    if (!loan && !selection.trimId) return;
    if (loan && (!Number.isInteger(months) || months < 1 || months > 120 || !Number.isInteger(downPercent) || downPercent < 0 || downPercent > 100)) {
      setNote("Phương án vay cần số tháng 1-120 và tỷ lệ trả trước 0-100%.");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      await apiFetch(DRAFTS_PATH, {
        method: "POST",
        token,
        body: JSON.stringify({
          ...selection,
          name,
          ...(loan ? { loan: { months, downPercent } } : {}),
        }),
      });
      track("garage_saved", { model, trimId });
      setNote("Đã lưu cấu hình vào gara.");
    } catch (error) {
      setNote(apiErrorMessageVi(error));
    } finally {
      setBusy(false);
    }
  }

  async function enableAlert() {
    if (!token) {
      goToLogin();
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const result = await apiFetch<WatchPutResult>(WATCHES_PATH + "/" + encodeURIComponent(trimId), {
        method: "PUT",
        token,
      });
      if (!result.already) track("alert_enabled", { model, trimId });
      setNote(result.already ? "Bạn đang theo dõi phiên bản này rồi." : "Đã bật báo giảm giá trong tài khoản.");
    } catch (error) {
      setNote(apiErrorMessageVi(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="my-3 w-full rounded-2xl border border-slate-200 bg-white p-4 text-left text-sm text-slate-900">
      {save && !detail && (
        <>
          <label className="mb-3 block">
            <input
              type="checkbox"
              checked={loan}
              onChange={(event) => setLoan(event.target.checked)}
              className={FOCUS}
            />{" "}
            Ghi chú phương án vay
          </label>
          {loan && (
            <div className="mb-3 flex flex-wrap gap-3">
              <label>
                Trả trước (%)
                <input
                  className={`ml-2 w-16 rounded border border-slate-300 px-1 py-0.5 ${FOCUS}`}
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={downPercent}
                  onChange={(event) => setDownPercent(Number(event.target.value))}
                />
              </label>
              <label>
                Số tháng
                <input
                  className={`ml-2 w-16 rounded border border-slate-300 px-1 py-0.5 ${FOCUS}`}
                  type="number"
                  min="1"
                  max="120"
                  step="1"
                  value={months}
                  onChange={(event) => setMonths(Number(event.target.value))}
                />
              </label>
            </div>
          )}
          <button
            type="button"
            className={`mr-4 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 py-2 font-semibold text-white disabled:opacity-60 ${FOCUS}`}
            disabled={busy}
            onClick={() => void saveDraft()}
          >
            Lưu cấu hình
          </button>
        </>
      )}
      {alert && (
        <>
          <button
            type="button"
            className={`inline-flex min-h-11 items-center rounded-full border border-blue-800 px-4 py-2 font-semibold text-blue-800 disabled:opacity-60 ${FOCUS}`}
            disabled={busy}
            onClick={() => void enableAlert()}
          >
            Báo khi giảm giá
          </button>
          <p className="mt-2 text-xs text-slate-600">
            Theo dõi giá niêm yết {title} mỗi 15 phút; không gồm mã giảm giá, phí, hoặc thay đổi do có phiên bản mới rẻ hơn.
            Có thể bỏ lỡ biến động giữa hai lần kiểm tra.
          </p>
        </>
      )}
      <p role="status" className="mt-2 text-xs">
        {note} {note && <a href="/me#garage" className="font-semibold underline">Xem gara</a>}
      </p>
    </div>
  );
}

export function GarageDrafts({ token }: { token: string }) {
  const save = useFeatureFlag("garageDrafts");
  const [rows, setRows] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(() => {
    if (!save) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    apiFetch<Draft[]>(DRAFTS_PATH, { token })
      .then((list) => {
        if (live) setRows(Array.isArray(list) ? list : []);
      })
      .catch((error) => {
        if (!live) return;
        setRows([]);
        setFailed(true);
        setMessage(apiErrorMessageVi(error));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, save, reloadKey]);

  useEffect(() => load(), [load]);

  if (!save) return null;

  async function mutate(path: string, method: string, confirmation: string, body?: unknown) {
    if (confirmation && !window.confirm(confirmation)) return;
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(path, { method, token, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      setMessage(method === "DELETE" ? "Đã xóa cấu hình." : "Đã cập nhật gara.");
      setFailed(false);
      setReloadKey((value) => value + 1);
    } catch (error) {
      setMessage(apiErrorMessageVi(error));
      if ((error as ApiError | null)?.status === 409) setReloadKey((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  function rename(draft: Draft) {
    const raw = window.prompt("Tên mới", draft.name);
    if (raw === null) return;
    const name = raw.trim();
    if (!name || name.length > 60) {
      setMessage("Tên cấu hình cần từ 1 đến 60 ký tự.");
      return;
    }
    void mutate(DRAFTS_PATH + "/" + encodeURIComponent(draft.id), "PATCH", "", {
      name,
      version: draft.version,
    });
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600">Cấu hình · {rows.length}/20</p>
        <button
          type="button"
          className={`inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 text-xs font-semibold text-slate-800 ${FOCUS}`}
          onClick={() => setReloadKey((value) => value + 1)}
        >
          Tải lại
        </button>
      </div>
      <p role="status" className="mt-2 text-xs text-slate-700">
        {message}
      </p>
      {loading ? (
        <p role="status" className="mt-3 text-xs text-slate-500">
          Đang tải gara...
        </p>
      ) : failed ? (
        <div role="alert" className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <p>{message || "Không tải được gara."}</p>
          <button
            type="button"
            className={`mt-2 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 font-semibold text-white ${FOCUS}`}
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Thử lại
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">
          Chưa lưu cấu hình nào.{" "}
          <a href="/configurator" className={`font-semibold text-[#0066CC] underline ${FOCUS}`}>
            Tạo cấu hình đầu tiên
          </a>
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {rows.map((draft) => (
            <article key={draft.id} className="rounded-2xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong>{draft.name}</strong>
                <span className="text-xs text-slate-600">
                  {draft.available
                    ? (draft.basePriceVnd ? formatVND(draft.basePriceVnd) + " giá niêm yết hiện tại" : "Đang tải giá")
                    : unavailableCopy(draft.reason)}
                </span>
              </div>
              {draft.selections.loan && (
                <p className="mt-1 text-xs text-slate-600">
                  Ghi chú vay: trả trước {draft.selections.loan.downPercent}% · {draft.selections.loan.months} tháng
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-4 text-sm font-semibold text-blue-800">
                {draft.available ? (
                  <a href={editLink(draft)} className={FOCUS}>
                    Mở cấu hình
                  </a>
                ) : (
                  <a href={editLink(draft)} className={FOCUS}>
                    Chọn lại
                  </a>
                )}
                {draft.available && (
                  <button
                    type="button"
                    disabled={busy}
                    className={FOCUS}
                    onClick={() =>
                      void mutate(DRAFTS_PATH, "POST", "", {
                        ...draft.selections,
                        name: (draft.name.slice(0, 50) + " (bản sao)").trim(),
                      })
                    }
                  >
                    Nhân bản
                  </button>
                )}
                <button type="button" disabled={busy} className={FOCUS} onClick={() => rename(draft)}>
                  Đổi tên
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={`text-red-700 ${FOCUS}`}
                  onClick={() =>
                    void mutate(
                      DRAFTS_PATH + "/" + encodeURIComponent(draft.id) + "?version=" + encodeURIComponent(String(draft.version)),
                      "DELETE",
                      `Xóa cấu hình "${draft.name}"?`,
                    )
                  }
                >
                  Xóa
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function PriceWatches({ token }: { token: string }) {
  const alert = useFeatureFlag("priceAlerts");
  const [rows, setRows] = useState<Watch[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyWatchId, setBusyWatchId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [emailPref, setEmailPref] = useState(false);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [prefsFailed, setPrefsFailed] = useState(false);
  const [prefsError, setPrefsError] = useState("");
  const [prefsMessage, setPrefsMessage] = useState("");
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsReloadKey, setPrefsReloadKey] = useState(0);

  const load = useCallback(() => {
    if (!alert) return;
    let live = true;
    setLoading(true);
    setFailed(false);
    apiFetch<unknown>(WATCHES_PATH, { token })
      .then((list) => {
        if (live) setRows(normalizePriceWatches(list));
      })
      .catch((error) => {
        if (!live) return;
        setRows([]);
        setFailed(true);
        setMessage(apiErrorMessageVi(error));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, alert, reloadKey]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    if (!alert) return;
    let live = true;
    setPrefsLoading(true);
    setPrefsFailed(false);
    setPrefsError("");
    apiFetch<unknown>("/me/notification-preferences", { token })
      .then((res) => {
        if (live) setEmailPref(priceAlertEmailEnabled(res));
      })
      .catch((error) => {
        if (!live) return;
        setPrefsFailed(true);
        setPrefsError(apiErrorMessageVi(error));
      })
      .finally(() => {
        if (live) setPrefsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, alert, prefsReloadKey]);

  if (!alert) return null;

  async function stop(watch: Watch) {
    if (!window.confirm(`Ngừng theo dõi giá "${watch.name}"?`)) return;
    setBusy(true);
    setBusyWatchId(watch.trimId);
    setMessage("");
    try {
      await apiFetch(WATCHES_PATH + "/" + encodeURIComponent(watch.trimId), { method: "DELETE", token });
      setMessage("Đã ngừng theo dõi phiên bản này.");
      setReloadKey((value) => value + 1);
    } catch (error) {
      setMessage(apiErrorMessageVi(error));
    } finally {
      setBusy(false);
      setBusyWatchId(null);
    }
  }

  async function resume(watch: Watch) {
    setBusy(true);
    setBusyWatchId(watch.trimId);
    setMessage("");
    try {
      await apiFetch(WATCHES_PATH + "/" + encodeURIComponent(watch.trimId), { method: "PUT", token });
      setMessage("Đã bật lại theo dõi phiên bản này.");
      setReloadKey((value) => value + 1);
    } catch (error) {
      setMessage(apiErrorMessageVi(error));
    } finally {
      setBusy(false);
      setBusyWatchId(null);
    }
  }

  async function toggleEmailPreference(next: boolean) {
    if (!token) return;
    setPrefsSaving(true);
    setPrefsMessage("");
    setPrefsError("");
    try {
      const saved = await apiFetch<unknown>("/me/notification-preferences", {
        method: "PUT",
        token,
        body: JSON.stringify({ priceAlertEmail: next }),
      });
      const enabled = saved === undefined ? next : priceAlertEmailEnabled(saved);
      setEmailPref(enabled);
      setPrefsMessage(enabled ? "Đã bật nhận email khi giá giảm." : "Đã tắt nhận email khi giá giảm.");
    } catch (error) {
      setPrefsError(apiErrorMessageVi(error));
    } finally {
      setPrefsSaving(false);
    }
  }

  const { active, paused } = partitionPriceWatches(rows);

  return (
    <div>
      <p className="text-xs text-slate-600">
        Theo dõi giá niêm yết mỗi 15 phút; không gồm mã giảm giá, phí, hoặc thay đổi do có phiên bản mới rẻ hơn. Có thể bỏ lỡ
        biến động giữa hai lần kiểm tra.
      </p>

      <section aria-label="Thông báo qua email" className="mt-4 rounded-2xl border border-slate-200 p-4">
        {prefsLoading ? (
          <p role="status" className="text-xs text-slate-500">
            Đang tải thiết lập email...
          </p>
        ) : prefsFailed ? (
          <div role="alert" className="space-y-2 text-xs text-red-700">
            <p>Không tải được thiết lập email. {prefsError}</p>
            <button
              type="button"
              className={`inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 font-semibold text-white ${FOCUS}`}
              onClick={() => setPrefsReloadKey((value) => value + 1)}
            >
              Thử lại
            </button>
          </div>
        ) : (
          <>
            <label
              htmlFor="price-watch-email"
              className={`flex min-h-11 items-start gap-3 text-sm font-semibold text-slate-900 ${
                prefsSaving ? "cursor-wait" : "cursor-pointer"
              }`}
            >
              <input
                id="price-watch-email"
                type="checkbox"
                role="switch"
                aria-checked={emailPref}
                checked={emailPref}
                disabled={prefsSaving}
                onChange={(event) => void toggleEmailPreference(event.target.checked)}
                className={`mt-0.5 h-5 w-5 shrink-0 accent-[#0066CC] disabled:opacity-60 ${FOCUS}`}
              />
              <span>Nhận email khi phiên bản đang theo dõi giảm giá</span>
            </label>
            <p className="mt-1 text-xs text-slate-600">
              Email chỉ được gửi sau khi bạn chủ động bật; có thể tắt tại đây bất kỳ lúc nào.
            </p>
            {prefsError && (
              <p role="alert" className="mt-2 text-xs font-semibold text-red-700">
                {prefsError}
              </p>
            )}
            <p role="status" className="mt-1 text-xs text-slate-700">
              {prefsMessage}
            </p>
          </>
        )}
      </section>

      <p role="status" className="mt-2 text-xs text-slate-700">
        {message}
      </p>
      {loading ? (
        <p role="status" className="mt-3 text-xs text-slate-500">
          Đang tải danh sách theo dõi...
        </p>
      ) : failed ? (
        <div role="alert" className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <p>{message || "Không tải được danh sách theo dõi."}</p>
          <button
            type="button"
            className={`mt-2 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 font-semibold text-white ${FOCUS}`}
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Thử lại
          </button>
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">Chưa theo dõi phiên bản nào.</p>
      ) : (
        <div className="mt-3 space-y-4">
          <section aria-label="Đang theo dõi" className="space-y-2">
            <p className="text-xs text-slate-600">Đang theo dõi · {active.length}</p>
            {active.length === 0 ? (
              <p className="text-xs text-slate-500">Chưa theo dõi phiên bản nào đang được bán.</p>
            ) : (
              active.map((watch) => (
                <div
                  key={watch.trimId}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3"
                >
                  <span className="min-w-0 break-words">
                    {watch.name} · <strong>{formatVND(watch.lastObservedVnd)}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    className={`inline-flex min-h-11 items-center rounded-full px-2 text-xs font-semibold text-red-700 disabled:opacity-60 ${FOCUS}`}
                    onClick={() => void stop(watch)}
                  >
                    {busy && busyWatchId === watch.trimId ? "Đang xử lý..." : "Ngừng theo dõi"}
                  </button>
                </div>
              ))
            )}
          </section>
          {paused.length > 0 && (
            <section aria-label="Tạm ngưng theo dõi" className="space-y-2">
              <p className="text-xs font-semibold text-amber-800">Tạm ngưng theo dõi · {paused.length}</p>
              {paused.map((watch) => (
                <div
                  key={watch.trimId}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm text-slate-900">
                      {watch.name} · <strong>{formatVND(watch.lastObservedVnd)}</strong>
                    </p>
                    <p className="mt-1 text-xs font-semibold text-amber-800">{watchPauseReasonVi(watch.pausedReason)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      className={`inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 text-xs font-semibold text-white disabled:opacity-60 disabled:cursor-wait ${FOCUS}`}
                      onClick={() => void resume(watch)}
                    >
                      {busy && busyWatchId === watch.trimId ? "Đang xử lý..." : "Bật lại theo dõi"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className={`inline-flex min-h-11 items-center rounded-full px-2 text-xs font-semibold text-red-700 disabled:opacity-60 ${FOCUS}`}
                      onClick={() => void stop(watch)}
                    >
                      Ngừng theo dõi
                    </button>
                  </div>
                </div>
              ))}
            </section>
          )}
          <a className={`mt-2 inline-flex min-h-11 items-center text-xs font-semibold underline ${FOCUS}`} href="/me?tab=notifications">
            Xem thông báo giá
          </a>
        </div>
      )}
    </div>
  );
}

/** Combined panel kept for callers that do not want the tabbed /me layout. */
export function Garage({ token }: { token: string }) {
  return (
    <div className="space-y-5">
      <GarageDrafts token={token} />
      <PriceWatches token={token} />
    </div>
  );
}
