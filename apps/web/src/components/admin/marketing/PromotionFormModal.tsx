"use client";

import { useEffect, useMemo, useState } from "react";
import { Alert, App, DatePicker, Form, Input, Modal, Select } from "antd";
import type { DatePickerProps } from "antd";
import dayjs from "dayjs";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export type PromotionModelLink = {
  promotionId: string;
  modelId: string;
};

export type PromotionExcludedTrimLink = {
  promotionId: string;
  trimId: string;
};

export type Promotion = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  discountType: string;
  discountValue?: string | number;
  maxDiscountVnd?: string | number | null;
  minVehiclePriceVnd?: string | number;
  startsAt: string;
  endsAt: string;
  status: string;
  stacking: string;
  models?: PromotionModelLink[];
  excludedTrims?: PromotionExcludedTrimLink[];
};

export type CatalogTrim = {
  id: string;
  name: string;
};

export type CatalogModel = {
  id: string;
  name: string;
  brand?: { name?: string | null } | null;
  trims?: CatalogTrim[];
};

type PromotionMutationBody = {
  code: string;
  name: string;
  description: string;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: number;
  maxDiscountVnd?: number | null;
  minVehiclePriceVnd: number;
  startsAt: string;
  endsAt: string;
  stacking: "EXCLUSIVE" | "STACKABLE";
  modelIds: string[];
  excludedTrimIds: string[];
};

type PromotionFormField =
  | "code"
  | "name"
  | "description"
  | "discountValue"
  | "maxDiscountVnd"
  | "minVehiclePriceVnd"
  | "startsAt"
  | "endsAt"
  | "modelIds"
  | "excludedTrimIds";

type PromotionFormErrors = Partial<Record<PromotionFormField, string>>;

const PROMOTION_FORM_FIELD_ORDER: PromotionFormField[] = [
  "code",
  "name",
  "description",
  "discountValue",
  "maxDiscountVnd",
  "minVehiclePriceVnd",
  "startsAt",
  "endsAt",
  "modelIds",
  "excludedTrimIds",
];

/** Giá trị DatePicker (dayjs) — cùng kiểu với các form khác của trang marketing. */
type PickerValue = NonNullable<Parameters<NonNullable<DatePickerProps["disabledDate"]>>[0]>;

export const DISCOUNT_TYPE_LABELS: Record<string, string> = {
  PERCENTAGE: "Theo phần trăm",
  FIXED: "Số tiền cố định",
};

export const STACKING_LABELS: Record<string, string> = {
  EXCLUSIVE: "Riêng",
  STACKABLE: "Cộng dồn",
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

export function modelDisplayName(model: CatalogModel) {
  return [model.brand?.name, model.name].filter(Boolean).join(" ");
}

function parseSafeInteger(raw: string) {
  if (!raw.trim()) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Nhập phần trăm như người vận hành đọc (10 = 10%, 12,5 = 12,5%) và đổi sang
 * điểm cơ sở nguyên mà API lưu (1000, 1250) bằng phép tách chuỗi, không qua
 * số thực — tránh 10,15 * 100 = 1014,9999…. Hai chữ số thập phân là giới hạn
 * tự nhiên của đơn vị (0,01% = 1 điểm cơ sở).
 */
function percentToBps(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const bps = whole * 100 + Number(fraction);
  return Number.isSafeInteger(bps) ? bps : null;
}

/** Điểm cơ sở -> chuỗi phần trăm hiển thị trong ô nhập (1250 -> "12,5"). */
function bpsToPercentInput(bps: number): string {
  const whole = Math.floor(bps / 100);
  const fraction = bps % 100;
  if (fraction === 0) return String(whole);
  const fractionText = String(fraction).padStart(2, "0").replace(/0+$/, "");
  return `${whole},${fractionText}`;
}

function toPickerValue(iso: string | null | undefined): PickerValue | null {
  if (!iso) return null;
  const parsed = dayjs(iso);
  return parsed.isValid() ? (parsed as PickerValue) : null;
}

export type PromotionFormModalProps = {
  open: boolean;
  mode: "create" | "edit";
  /** Row being edited; ignored in create mode. */
  initial?: Promotion | null;
  models: CatalogModel[];
  catalogReady: boolean;
  onClose: () => void;
  /** Saved row straight from the server response — create carries the new row, edit the updated one. */
  onSaved: (promotion: Promotion, mode: "create" | "edit") => void;
};

/**
 * Create/edit shared form for vehicle promotions. ONE validation and one
 * mutation path for both modes so the edit can never drift from the create
 * rules; the edit simply PATCHes the same field set to the extended endpoint
 * and the server computes the honest diff.
 */
export function PromotionFormModal({ open, mode, initial, models, catalogReady, onClose, onSaved }: PromotionFormModalProps) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [formErrors, setFormErrors] = useState<PromotionFormErrors>({});

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [discountType, setDiscountType] = useState<"PERCENTAGE" | "FIXED">("PERCENTAGE");
  const [discountValue, setDiscountValue] = useState("");
  const [maxDiscountVnd, setMaxDiscountVnd] = useState("");
  const [minVehiclePriceVnd, setMinVehiclePriceVnd] = useState("0");
  const [startsAt, setStartsAt] = useState<PickerValue | null>(null);
  const [endsAt, setEndsAt] = useState<PickerValue | null>(null);
  const [stacking, setStacking] = useState<"EXCLUSIVE" | "STACKABLE">("EXCLUSIVE");
  const [modelIds, setModelIds] = useState<string[]>([]);
  const [excludedTrimIds, setExcludedTrimIds] = useState<string[]>([]);

  const sortedModels = useMemo(
    () => [...models].sort((a, b) => modelDisplayName(a).localeCompare(modelDisplayName(b), "vi")),
    [models],
  );

  const modelOptions = useMemo(
    () => sortedModels.map((model) => ({ label: modelDisplayName(model), value: model.id })),
    [sortedModels],
  );

  const trimOptions = useMemo(() => {
    const selected = new Set(modelIds);
    return sortedModels
      .filter((model) => selected.size === 0 || selected.has(model.id))
      .flatMap((model) =>
        (model.trims ?? []).map((trim) => ({
          label: `${modelDisplayName(model)} · ${trim.name}`,
          value: trim.id,
        })),
      );
  }, [modelIds, sortedModels]);

  // Every open re-seeds the form from the row being edited (or blank for
  // create), so a closed modal never leaks stale values into the next session.
  useEffect(() => {
    if (!open) return;
    setFormError("");
    setFormErrors({});
    setBusy(false);
    if (mode === "edit" && initial) {
      const initialType = initial.discountType === "FIXED" ? "FIXED" : "PERCENTAGE";
      setCode(initial.code ?? "");
      setName(initial.name ?? "");
      setDescription(initial.description ?? "");
      setDiscountType(initialType);
      // API trả điểm cơ sở cho PERCENTAGE; form hiển thị lại theo phần trăm.
      setDiscountValue(
        initial.discountValue == null
          ? ""
          : initialType === "FIXED"
            ? String(initial.discountValue)
            : bpsToPercentInput(Number(initial.discountValue)),
      );
      setMaxDiscountVnd(initial.maxDiscountVnd == null ? "" : String(initial.maxDiscountVnd));
      setMinVehiclePriceVnd(initial.minVehiclePriceVnd == null ? "0" : String(initial.minVehiclePriceVnd));
      setStartsAt(toPickerValue(initial.startsAt));
      setEndsAt(toPickerValue(initial.endsAt));
      setStacking(initial.stacking === "STACKABLE" ? "STACKABLE" : "EXCLUSIVE");
      setModelIds(Array.from(new Set((initial.models ?? []).map((link) => link.modelId))));
      setExcludedTrimIds(Array.from(new Set((initial.excludedTrims ?? []).map((link) => link.trimId))));
      return;
    }
    setCode("");
    setName("");
    setDescription("");
    setDiscountType("PERCENTAGE");
    setDiscountValue("");
    setMaxDiscountVnd("");
    setMinVehiclePriceVnd("0");
    setStartsAt(null);
    setEndsAt(null);
    setStacking("EXCLUSIVE");
    setModelIds([]);
    setExcludedTrimIds([]);
  }, [open, mode, initial]);

  function clearFieldError(field: PromotionFormField) {
    setFormErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
    setFormError("");
  }

  function fieldValidation(field: PromotionFormField) {
    const messageText = formErrors[field];
    return messageText ? { validateStatus: "error" as const, help: messageText } : {};
  }

  function changeModelIds(nextModelIds: string[]) {
    const uniqueModelIds = Array.from(new Set(nextModelIds));
    setModelIds(uniqueModelIds);
    clearFieldError("modelIds");

    // modelIds rỗng nghĩa là áp dụng cho toàn bộ danh mục; khi thu hẹp phạm vi,
    // loại bỏ ngay các phiên bản không còn thuộc mẫu xe được chọn.
    if (uniqueModelIds.length === 0) return;
    const selected = new Set(uniqueModelIds);
    const allowedTrimIds = new Set(
      models
        .filter((model) => selected.has(model.id))
        .flatMap((model) => (model.trims ?? []).map((trim) => trim.id)),
    );
    setExcludedTrimIds((previous) => previous.filter((trimId) => allowedTrimIds.has(trimId)));
  }

  function validateForm(): PromotionFormErrors {
    const errors: PromotionFormErrors = {};
    if (code.trim().length < 3) {
      errors.code = "Mã chương trình phải có ít nhất 3 ký tự.";
    }
    if (!name.trim()) {
      errors.name = "Vui lòng nhập tên chương trình.";
    }
    if (!description.trim()) {
      errors.description = "Vui lòng nhập mô tả chương trình.";
    }

    if (discountType === "PERCENTAGE") {
      const bps = percentToBps(discountValue);
      if (bps === null || bps <= 0) {
        errors.discountValue = "Mức giảm theo phần trăm phải lớn hơn 0 (ví dụ 10 = 10%).";
      } else if (bps > 10000) {
        errors.discountValue = "Mức giảm theo phần trăm tối đa là 100%.";
      }
    } else {
      const parsedDiscountValue = parseSafeInteger(discountValue);
      if (parsedDiscountValue === null || parsedDiscountValue <= 0) {
        errors.discountValue = "Số tiền giảm phải là số nguyên dương tính bằng đồng.";
      }
    }

    if (maxDiscountVnd.trim()) {
      const parsedMaxDiscount = parseSafeInteger(maxDiscountVnd);
      if (parsedMaxDiscount === null || parsedMaxDiscount <= 0) {
        errors.maxDiscountVnd = "Mức giảm tối đa phải là số nguyên dương tính bằng đồng.";
      }
    }

    const parsedMinVehiclePrice = parseSafeInteger(minVehiclePriceVnd);
    if (parsedMinVehiclePrice === null || parsedMinVehiclePrice < 0) {
      errors.minVehiclePriceVnd = "Giá xe tối thiểu phải là số nguyên không âm tính bằng đồng.";
    }

    if (!startsAt) {
      errors.startsAt = "Vui lòng chọn thời điểm bắt đầu.";
    }
    if (!endsAt) {
      errors.endsAt = "Vui lòng chọn thời điểm kết thúc.";
    } else if (startsAt && startsAt.valueOf() >= endsAt.valueOf()) {
      errors.endsAt = "Thời điểm kết thúc phải sau thời điểm bắt đầu.";
    }

    if (modelIds.length > 50) {
      errors.modelIds = "Một chương trình chỉ áp dụng tối đa 50 mẫu xe.";
    }
    if (excludedTrimIds.length > 50) {
      errors.excludedTrimIds = "Một chương trình chỉ loại trừ tối đa 50 phiên bản.";
    }

    return errors;
  }

  async function save() {
    if (busy) return;
    if (!catalogReady) {
      setFormError("Danh mục xe chưa tải được. Vui lòng thử tải lại trước khi lưu chương trình.");
      return;
    }

    const errors = validateForm();
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      setFormError("Vui lòng kiểm tra các trường được đánh dấu.");
      requestAnimationFrame(() => {
        const firstInvalid = PROMOTION_FORM_FIELD_ORDER.find((field) => errors[field]);
        const input = firstInvalid ? document.getElementById(`promotion-${firstInvalid}`) : null;
        input?.focus();
      });
      return;
    }

    // validateForm đã chặn mọi trường hợp không đổi được sang điểm cơ sở.
    const parsedDiscountValue =
      discountType === "PERCENTAGE" ? (percentToBps(discountValue) ?? 0) : Number(discountValue);
    const parsedMinVehiclePrice = Number(minVehiclePriceVnd);
    // Edit gửi maxDiscountVnd: null để xóa trần giảm khi ô trống — đây là hai
    // nullable column duy nhất mà PATCH hiểu ngữ nghĩa "xóa giá trị".
    const body: PromotionMutationBody = {
      code: code.trim(),
      name: name.trim(),
      description: description.trim(),
      discountType,
      discountValue: parsedDiscountValue,
      minVehiclePriceVnd: parsedMinVehiclePrice,
      startsAt: startsAt!.toISOString(),
      endsAt: endsAt!.toISOString(),
      stacking,
      modelIds,
      excludedTrimIds,
      ...(maxDiscountVnd.trim()
        ? { maxDiscountVnd: Number(maxDiscountVnd) }
        : mode === "edit"
          ? { maxDiscountVnd: null }
          : {}),
    };

    setBusy(true);
    setFormError("");
    try {
      const saved =
        mode === "edit" && initial
          ? await apiFetch<Promotion>(`/admin/promotions/${initial.id}`, {
              method: "PATCH",
              token: token(),
              body: JSON.stringify(body),
            })
          : await apiFetch<Promotion>("/admin/promotions", {
              method: "POST",
              token: token(),
              body: JSON.stringify(body),
            });
      void message.success(
        mode === "edit" ? `Đã cập nhật chương trình ưu đãi ${body.code}.` : `Đã tạo chương trình ưu đãi ${body.code}.`,
      );
      onSaved(saved, mode);
    } catch (e) {
      setFormError(apiErrorMessageVi(e, { 409: "Mã chương trình đã tồn tại. Vui lòng chọn mã khác." }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={mode === "edit" ? `Sửa chương trình ${initial?.code ?? ""}` : "Tạo mới chương trình ưu đãi"}
      okText={mode === "edit" ? "Lưu thay đổi" : "Tạo chương trình"}
      cancelText="Hủy"
      confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      onOk={() => void save()}
      onCancel={() => {
        if (!busy) onClose();
      }}
      mask={{ closable: !busy }}
      width={840}
    >
      {formError && <Alert type="error" showIcon title={formError} style={{ marginBottom: 16 }} />}
      <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
        <Form.Item label="Mã chương trình" required {...fieldValidation("code")}>
          <Input
            id="promotion-code"
            aria-label="Mã chương trình ưu đãi"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              clearFieldError("code");
            }}
            placeholder="TET2026"
          />
        </Form.Item>
        <Form.Item label="Tên chương trình" required {...fieldValidation("name")}>
          <Input
            id="promotion-name"
            aria-label="Tên chương trình ưu đãi"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearFieldError("name");
            }}
            placeholder="Ưu đãi đầu năm"
          />
        </Form.Item>
        <Form.Item label="Mô tả" required className="sm:col-span-2" {...fieldValidation("description")}>
          <Input.TextArea
            id="promotion-description"
            aria-label="Mô tả chương trình ưu đãi"
            rows={3}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              clearFieldError("description");
            }}
            placeholder="Phạm vi và điều kiện áp dụng của chương trình"
          />
        </Form.Item>
        <Form.Item label="Loại giảm giá" required>
          <Select<"PERCENTAGE" | "FIXED">
            aria-label="Loại giảm giá của chương trình"
            value={discountType}
            onChange={(value) => {
              if (value !== discountType) {
                // Đổi đơn vị thì xoá giá trị cũ: "10" của % không được lặng lẽ
                // trở thành 10 đồng khi chuyển sang số tiền cố định.
                setDiscountValue("");
                clearFieldError("discountValue");
              }
              setDiscountType(value);
            }}
            options={[
              { label: DISCOUNT_TYPE_LABELS.PERCENTAGE, value: "PERCENTAGE" },
              { label: DISCOUNT_TYPE_LABELS.FIXED, value: "FIXED" },
            ]}
          />
        </Form.Item>
        <Form.Item
          label={discountType === "PERCENTAGE" ? "Mức giảm (%)" : "Số tiền giảm (₫)"}
          required
          {...fieldValidation("discountValue")}
        >
          <Input
            id="promotion-discountValue"
            aria-label={
              discountType === "PERCENTAGE"
                ? "Mức giảm theo phần trăm của chương trình"
                : "Số tiền giảm của chương trình"
            }
            value={discountValue}
            onChange={(event) => {
              setDiscountValue(event.target.value);
              clearFieldError("discountValue");
            }}
            placeholder={discountType === "PERCENTAGE" ? "10" : "30000000"}
            {...(discountType === "PERCENTAGE"
              ? ({ type: "text", inputMode: "decimal" } as const)
              : ({ type: "number", inputMode: "numeric", min: 1, step: 1 } as const))}
          />
        </Form.Item>
        <Form.Item label="Giảm tối đa (₫)" {...fieldValidation("maxDiscountVnd")}>
          <Input
            id="promotion-maxDiscountVnd"
            aria-label="Mức giảm tối đa của chương trình"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={maxDiscountVnd}
            onChange={(event) => {
              setMaxDiscountVnd(event.target.value);
              clearFieldError("maxDiscountVnd");
            }}
            placeholder="Không bắt buộc"
          />
        </Form.Item>
        <Form.Item label="Giá xe tối thiểu (₫)" required {...fieldValidation("minVehiclePriceVnd")}>
          <Input
            id="promotion-minVehiclePriceVnd"
            aria-label="Giá xe tối thiểu để áp dụng chương trình"
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            value={minVehiclePriceVnd}
            onChange={(event) => {
              setMinVehiclePriceVnd(event.target.value);
              clearFieldError("minVehiclePriceVnd");
            }}
            placeholder="0"
          />
        </Form.Item>
        <Form.Item label="Bắt đầu" required {...fieldValidation("startsAt")}>
          <DatePicker
            id="promotion-startsAt"
            aria-label="Thời điểm bắt đầu chương trình ưu đãi"
            showTime
            value={startsAt}
            onChange={(value) => {
              setStartsAt(value);
              clearFieldError("startsAt");
              clearFieldError("endsAt");
            }}
            className="w-full"
          />
        </Form.Item>
        <Form.Item label="Kết thúc" required {...fieldValidation("endsAt")}>
          <DatePicker
            id="promotion-endsAt"
            aria-label="Thời điểm kết thúc chương trình ưu đãi"
            showTime
            value={endsAt}
            onChange={(value) => {
              setEndsAt(value);
              clearFieldError("endsAt");
            }}
            className="w-full"
          />
        </Form.Item>
        <Form.Item
          label="Kiểu cộng dồn"
          required
          extra="Các ưu đãi “Riêng” không xếp chồng nhau; ưu đãi “Cộng dồn” có thể áp dụng cùng nhóm khác."
        >
          <Select<"EXCLUSIVE" | "STACKABLE">
            aria-label="Kiểu cộng dồn của chương trình"
            value={stacking}
            onChange={(value) => setStacking(value)}
            options={[
              { label: STACKING_LABELS.EXCLUSIVE, value: "EXCLUSIVE" },
              { label: STACKING_LABELS.STACKABLE, value: "STACKABLE" },
            ]}
          />
        </Form.Item>
        <Form.Item
          label="Mẫu xe áp dụng"
          className="sm:col-span-2"
          extra="Để trống để áp dụng cho tất cả mẫu xe."
          {...fieldValidation("modelIds")}
        >
          <Select<string[]>
            id="promotion-modelIds"
            aria-label="Mẫu xe áp dụng chương trình"
            mode="multiple"
            allowClear
            showSearch
            optionFilterProp="label"
            value={modelIds}
            onChange={(value) => changeModelIds(value)}
            options={modelOptions}
            placeholder="Chọn mẫu xe"
            maxCount={50}
          />
        </Form.Item>
        <Form.Item
          label="Phiên bản loại trừ"
          className="sm:col-span-2"
          extra="Chỉ chọn được phiên bản thuộc phạm vi mẫu xe áp dụng."
          {...fieldValidation("excludedTrimIds")}
        >
          <Select<string[]>
            id="promotion-excludedTrimIds"
            aria-label="Phiên bản xe bị loại trừ khỏi chương trình"
            mode="multiple"
            allowClear
            showSearch
            optionFilterProp="label"
            value={excludedTrimIds}
            onChange={(value) => {
              setExcludedTrimIds(Array.from(new Set(value)));
              clearFieldError("excludedTrimIds");
            }}
            options={trimOptions}
            placeholder={trimOptions.length > 0 ? "Chọn phiên bản loại trừ" : "Không có phiên bản trong phạm vi đã chọn"}
            maxCount={50}
            disabled={trimOptions.length === 0}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
