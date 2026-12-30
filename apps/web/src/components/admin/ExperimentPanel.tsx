"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Alert, Button, Card, Spin, Tag } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

type ExperimentName = "home_resume" | "pdp_cta" | "voucher_offer";
type Group = "control" | "personal" | "variant";
type Status = "invalid_srm" | "collect_more" | "ship" | "stop" | "no_winner";

const EXPERIMENT_OPTIONS: Array<{ value: ExperimentName; label: string }> = [
  { value: "home_resume", label: "Tiếp tục hành trình (home_resume)" },
  { value: "pdp_cta", label: "CTA trang chi tiết xe (pdp_cta)" },
  { value: "voucher_offer", label: "Ưu đãi mã giảm giá (voucher_offer)" },
];

type ExperimentArm = { group: Group; visitors: number; conversions: number; rate: number };
type ExperimentEvaluation = {
  status: Status;
  baselineRate: number;
  baselineSource: "provided" | "control_observed" | "default";
  mdeRelative: number;
  alpha: number;
  power: number;
  requiredPerArm: number;
  totalRequired: number;
  observed: { control: number; variant: number; total: number };
  sampleRemaining: number;
  srm: { chiSquare: number; pValue: number; srm: boolean; total: number; expectedPerArm: number };
  controlRate: number;
  variantRate: number;
  absoluteLift: number;
  relativeLift: number | null;
  pValue: number;
  ci95: { lower: number; upper: number };
  significant: boolean;
};
type ExperimentResponse = {
  experiment: string;
  days: number;
  baselineRate: number;
  baselineSource: string;
  mdeRelative: number;
  alpha: number;
  power: number;
  requiredPerArm: number;
  totalRequired: number;
  arms: ExperimentArm[];
  evaluation: ExperimentEvaluation;
};

const STATUS_COPY: Record<Status, { label: string; color: string }> = {
  invalid_srm: { label: "Phát hiện lệch phân bổ (SRM)", color: "warning" },
  collect_more: { label: "Chưa đủ mẫu", color: "default" },
  ship: { label: "Có thể triển khai", color: "success" },
  stop: { label: "Dừng biến thể", color: "error" },
  no_winner: { label: "Chưa có khác biệt", color: "default" },
};

const ARM_LABELS: Record<Group, string> = {
  control: "Nhóm đối chứng (control)",
  personal: "Nhóm cá nhân hóa (personal)",
  variant: "Nhóm biến thể (variant)",
};

const pct = (value: number | null | undefined, digits = 2) => {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${(value * 100).toLocaleString("vi-VN", { maximumFractionDigits: digits })}%`;
};

const formatP = (value: number) => {
  if (!Number.isFinite(value)) return "—";
  if (value < 0.0001) return "< 0,0001";
  return value.toLocaleString("vi-VN", { maximumFractionDigits: 4 });
};

const START_BASELINE_PERCENT = 5;
const START_MDE_PERCENT = 10;

export function ExperimentPanel() {
  const [enabled, setEnabled] = useState(false);
  const [experiment, setExperiment] = useState<ExperimentName>("home_resume");
  const [draftBaseline, setDraftBaseline] = useState(String(START_BASELINE_PERCENT));
  const [draftMde, setDraftMde] = useState(String(START_MDE_PERCENT));
  const [draftAutoBaseline, setDraftAutoBaseline] = useState(false);
  const [applied, setApplied] = useState({
    baselinePercent: START_BASELINE_PERCENT,
    mdePercent: START_MDE_PERCENT,
    autoBaseline: false,
  });
  const [data, setData] = useState<ExperimentResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState("");
  const [formError, setFormError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const token = localStorage.getItem(STORAGE_KEYS.token);
    apiFetch<Array<{ key: string; enabled: boolean }>>("/admin/feature-flags", { token })
      .then((rows) =>
        setEnabled(Array.isArray(rows) && rows.some((flag) => flag.key === "funnelDashboard" && flag.enabled)),
      )
      .catch(() => setEnabled(false));
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed("");
    // Auto mode omits baselineRate so the server can use the observed control
    // rate or its safe default instead of the planning assumption.
    const params = new URLSearchParams({
      mdeRelative: String(applied.mdePercent / 100),
    });
    if (!applied.autoBaseline) {
      params.set("baselineRate", String(applied.baselinePercent / 100));
    }
    params.set("experiment", experiment);
    apiFetch<ExperimentResponse>(`/admin/analytics/experiments?${params.toString()}`, {
      token: localStorage.getItem(STORAGE_KEYS.token),
      signal: controller.signal,
    })
      .then((response) => {
        if (!controller.signal.aborted) setData(response);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setFailed(apiErrorMessageVi(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [enabled, applied, experiment, reloadKey]);

  if (!enabled) return null;

  function applyForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mdePercent = Number(draftMde);
    let baselinePercent = START_BASELINE_PERCENT;
    if (!draftAutoBaseline) {
      baselinePercent = Number(draftBaseline);
      if (!Number.isFinite(baselinePercent) || baselinePercent <= 0 || baselinePercent >= 100) {
        setFormError("Tỷ lệ cơ sở phải lớn hơn 0 và nhỏ hơn 100%.");
        return;
      }
    }
    if (!Number.isFinite(mdePercent) || mdePercent <= 0 || mdePercent > 200) {
      setFormError("Mức cải thiện tương đối phải lớn hơn 0 và không vượt quá 200%.");
      return;
    }
    if (!draftAutoBaseline && baselinePercent * (1 + mdePercent / 100) >= 100) {
      setFormError("Tỷ lệ dự kiến của nhóm biến thể phải nhỏ hơn 100%.");
      return;
    }
    setFormError("");
    setApplied({ baselinePercent, mdePercent, autoBaseline: draftAutoBaseline });
  }

  const evaluation = data?.evaluation;
  const status = evaluation ? (STATUS_COPY[evaluation.status] ?? STATUS_COPY.collect_more) : null;
  const baselineNote =
    evaluation?.baselineSource === "default"
      ? `Chưa có tỷ lệ cơ sở quan sát được; đang dùng giả định ${pct(evaluation.baselineRate, 1)}.`
      : evaluation?.baselineSource === "control_observed"
        ? `Tỷ lệ cơ sở lấy từ nhóm đối chứng quan sát được (${pct(evaluation.baselineRate)}).`
        : evaluation
          ? `Tỷ lệ cơ sở theo thiết lập (${pct(evaluation.baselineRate)}).`
          : "";

  return (
    <Card title="Thí nghiệm A/B · Đánh giá theo giai đoạn">
      <div className="space-y-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="experiment-name" className="text-xs font-semibold text-slate-600">
            Thí nghiệm
          </label>
          <select
            id="experiment-name"
            name="experiment"
            value={experiment}
            onChange={(event) => setExperiment(event.target.value as ExperimentName)}
            className={`min-h-11 w-full max-w-md rounded border border-slate-300 bg-white px-3 py-2 text-sm ${FOCUS}`}
          >
            {EXPERIMENT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <form className="flex flex-wrap items-end gap-3" aria-label="Thiết lập thí nghiệm" onSubmit={applyForm}>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="experiment-auto-baseline"
              className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700"
            >
              <input
                id="experiment-auto-baseline"
                name="autoBaseline"
                type="checkbox"
                checked={draftAutoBaseline}
                onChange={(event) => setDraftAutoBaseline(event.target.checked)}
                aria-describedby={draftAutoBaseline ? "experiment-auto-baseline-hint" : undefined}
                className={`h-5 w-5 accent-[#0066CC] ${FOCUS}`}
              />
              Tự động dùng tỷ lệ nhóm đối chứng
            </label>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="experiment-baseline" className="text-xs font-semibold text-slate-600">
              Tỷ lệ cơ sở giả định (%)
            </label>
            <input
              id="experiment-baseline"
              name="baselinePercent"
              type="number"
              inputMode="decimal"
              min="0.1"
              max="99"
              step="0.1"
              value={draftBaseline}
              disabled={draftAutoBaseline}
              onChange={(event) => setDraftBaseline(event.target.value)}
              className={`min-h-11 w-36 rounded border border-slate-300 px-3 py-2 ${
                draftAutoBaseline ? "cursor-not-allowed bg-slate-100 text-slate-400" : ""
              } ${FOCUS}`}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="experiment-mde" className="text-xs font-semibold text-slate-600">
              Mức cải thiện tương đối tối thiểu (%)
            </label>
            <input
              id="experiment-mde"
              name="mdePercent"
              type="number"
              inputMode="decimal"
              min="0.1"
              max="200"
              step="0.1"
              value={draftMde}
              onChange={(event) => setDraftMde(event.target.value)}
              className={`min-h-11 w-48 rounded border border-slate-300 px-3 py-2 ${FOCUS}`}
            />
          </div>
          <Button type="primary" htmlType="submit" className={`min-h-11 ${FOCUS}`}>
            Cập nhật
          </Button>
        </form>

        {draftAutoBaseline && (
          <p id="experiment-auto-baseline-hint" className="text-xs text-slate-500">
            Tỷ lệ cơ sở do máy chủ tự lấy từ nhóm đối chứng quan sát được, hoặc dùng giả định 5% nếu chưa có dữ liệu.
          </p>
        )}

        {formError && <Alert type="error" showIcon title={formError} />}

        {loading ? (
          <div role="status" className="flex items-center gap-2 py-6 text-sm text-slate-500">
            <Spin aria-hidden="true" />
            <span>Đang tải thí nghiệm…</span>
          </div>
        ) : failed ? (
          <div className="space-y-3">
            <Alert type="error" showIcon title={failed} />
            <Button className={`min-h-11 ${FOCUS}`} onClick={() => setReloadKey((value) => value + 1)}>
              Thử lại
            </Button>
          </div>
        ) : data && evaluation && status ? (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Cửa sổ {data.days.toLocaleString("vi-VN")} ngày gần nhất · {baselineNote}
            </p>

            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-base font-semibold text-slate-800">
                Cần {data.requiredPerArm.toLocaleString("vi-VN")} phiên mỗi nhánh
              </p>
              <p className="text-xs text-slate-600">
                Tổng {data.totalRequired.toLocaleString("vi-VN")} phiên cho hai nhánh để phát hiện mức cải thiện
                tương đối {pct(data.mdeRelative, 1)} ở α = {evaluation.alpha.toLocaleString("vi-VN")} và công suất{" "}
                {pct(evaluation.power, 0)}.
              </p>
            </div>

            <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-700">Trạng thái:</span>
              <Tag color={status.color}>{status.label}</Tag>
            </div>

            {evaluation.srm.srm && (
              <Alert
                type="warning"
                showIcon
                title="Phát hiện lệch phân bổ (SRM)"
                description={`Tỷ lệ phiên giữa hai nhánh lệch khỏi 50/50 (p = ${formatP(evaluation.srm.pValue)}). Kết quả không hợp lệ để kết luận.`}
              />
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {data.arms.map((arm) => (
                <div key={arm.group} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-sm font-semibold text-slate-800">{ARM_LABELS[arm.group] ?? arm.group}</p>
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">Phiên</dt>
                      <dd className="tabular-nums">{arm.visitors.toLocaleString("vi-VN")}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Chuyển đổi</dt>
                      <dd className="tabular-nums">{arm.conversions.toLocaleString("vi-VN")}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Tỷ lệ</dt>
                      <dd className="tabular-nums">{pct(arm.rate)}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>

            {evaluation.status === "collect_more" && (
              <p className="text-sm text-slate-600">
                Còn thiếu {evaluation.sampleRemaining.toLocaleString("vi-VN")} phiên (cộng cả hai nhánh) để đủ mẫu tối
                thiểu.
              </p>
            )}

            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">p-value (hai phía)</dt>
                <dd className="tabular-nums">{formatP(evaluation.pValue)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Chênh lệch (biến thể − đối chứng)</dt>
                <dd className="tabular-nums">
                  {pct(evaluation.absoluteLift)} điểm phần trăm
                  {evaluation.relativeLift == null ? " · tương đối —" : ` · tương đối ${pct(evaluation.relativeLift)}`}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Khoảng tin cậy 95% cho chênh lệch</dt>
                <dd className="tabular-nums">
                  {pct(evaluation.ci95.lower)} đến {pct(evaluation.ci95.upper)} (điểm phần trăm)
                </dd>
              </div>
            </dl>

            <p className="text-xs text-slate-500">
              Khác biệt chỉ là tương quan, không chứng minh nhân quả. Không dừng thí nghiệm sớm chỉ vì p-value nhỏ;
              chỉ kết luận khi đủ mẫu theo kế hoạch và phân bổ không lệch (SRM).
            </p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
