"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { DatePickerProps, TableProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { StatusTag } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type PromotionModelLink = {
  promotionId: string;
  modelId: string;
};

type PromotionExcludedTrimLink = {
  promotionId: string;
  trimId: string;
};

type Promotion = {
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

type CatalogTrim = {
  id: string;
  name: string;
};

type CatalogModel = {
  id: string;
  name: string;
  brand?: { name?: string | null } | null;
  trims?: CatalogTrim[];
};

type CreatePromotionBody = {
  code: string;
  name: string;
  description: string;
  discountType: "PERCENTAGE" | "FIXED";
  discountValue: number;
  maxDiscountVnd?: number;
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

const DISCOUNT_TYPE_LABELS: Record<string, string> = {
  PERCENTAGE: "Theo phần trăm",
  FIXED: "Số tiền cố định",
};

const STACKING_LABELS: Record<string, string> = {
  EXCLUSIVE: "Riêng",
  STACKABLE: "Cộng dồn",
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const vnd = (value: string | number | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")} ₫`;

function enumLabel(labels: Record<string, string>, value: string | undefined) {
  return labels[value ?? ""] ?? value ?? "—";
}

function formatDateTimeVi(iso: string | null | undefined) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return DATE_TIME_FORMATTER.format(date);
}

function discountText(promotion: Pick<Promotion, "discountType" | "discountValue">) {
  if (promotion.discountType === "PERCENTAGE") {
    return `${(Number(promotion.discountValue ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
  }
  return vnd(promotion.discountValue);
}

function modelDisplayName(model: CatalogModel) {
  return [model.brand?.name, model.name].filter(Boolean).join(" ");
}

function displayStatus(promotion: Promotion) {
  if (promotion.status !== "ACTIVE") {
    return { status: "DISABLED", label: "Tắt" };
  }
  const now = Date.now();
  const startsAt = new Date(promotion.startsAt).getTime();
  const endsAt = new Date(promotion.endsAt).getTime();
  if (!Number.isNaN(endsAt) && endsAt < now) return { status: "EXPIRED", label: "Hết hạn" };
  if (!Number.isNaN(startsAt) && startsAt > now) return { status: "PENDING", label: "Sắp diễn ra" };
  return { status: "RUNNING", label: "Đang chạy" };
}

function parseSafeInteger(raw: string) {
  if (!raw.trim()) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

export function PromotionsSection() {
  const { message } = App.useApp();
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [catalogReady, setCatalogReady] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [detail, setDetail] = useState<Promotion | null>(null);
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

  const modelLabelById = useMemo(() => new Map(models.map((model) => [model.id, modelDisplayName(model)])), [models]);

  const trimLabelById = useMemo(
    () =>
      new Map(
        models.flatMap((model) =>
          (model.trims ?? []).map((trim) => [trim.id, `${modelDisplayName(model)} · ${trim.name}`] as const),
        ),
      ),
    [models],
  );

  const load = useCallback(async () => {
    setError("");
    setCatalogError("");
    const auth = { token: token() };
    const [promotionsResult, catalogResult] = await Promise.allSettled([
      apiFetch<Promotion[]>("/admin/promotions", auth),
      apiFetch<{ data: CatalogModel[] }>("/admin/catalog/vehicles?pageSize=100", auth),
    ]);

    if (promotionsResult.status === "fulfilled") {
      setPromotions(Array.isArray(promotionsResult.value) ? promotionsResult.value : []);
    } else {
      setError(apiErrorMessageVi(promotionsResult.reason));
    }

    if (catalogResult.status === "fulfilled") {
      setModels(Array.isArray(catalogResult.value.data) ? catalogResult.value.data : []);
      setCatalogReady(true);
    } else {
      setCatalogError(apiErrorMessageVi(catalogResult.reason));
    }

    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  function resetForm() {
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
    setFormErrors({});
    setFormError("");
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

    const parsedDiscountValue = parseSafeInteger(discountValue);
    if (parsedDiscountValue === null || parsedDiscountValue <= 0) {
      errors.discountValue =
        discountType === "PERCENTAGE"
          ? "Giá trị theo phần trăm phải là số nguyên dương tính bằng điểm cơ sở."
          : "Giá trị giảm cố định phải là số nguyên dương tính bằng đồng.";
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

  async function createPromotion() {
    if (busy) return;
    if (!catalogReady) {
      setFormError("Danh mục xe chưa tải được. Vui lòng thử tải lại trước khi tạo chương trình.");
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

    const parsedDiscountValue = Number(discountValue);
    const parsedMinVehiclePrice = Number(minVehiclePriceVnd);
    const body: CreatePromotionBody = {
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
      ...(maxDiscountVnd.trim() ? { maxDiscountVnd: Number(maxDiscountVnd) } : {}),
    };

    setBusy(true);
    setFormError("");
    try {
      await apiFetch("/admin/promotions", {
        method: "POST",
        token: token(),
        body: JSON.stringify(body),
      });
      void message.success(`Đã tạo chương trình ưu đãi ${body.code}.`);
      resetForm();
      setShowForm(false);
      await load();
    } catch (e) {
      setFormError(apiErrorMessageVi(e, { 409: "Mã chương trình đã tồn tại. Vui lòng chọn mã khác." }));
    } finally {
      setBusy(false);
    }
  }

  async function setPromotionStatus(row: Promotion, status: "ACTIVE" | "DISABLED") {
    if (busyId) return;
    setBusyId(row.id);
    setActionError("");
    try {
      await apiFetch(`/admin/promotions/${row.id}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      void message.success(status === "ACTIVE" ? `Đã bật chương trình ${row.code}.` : `Đã tắt chương trình ${row.code}.`);
      await load();
    } catch (e) {
      setActionError(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  const columns: TableProps<Promotion>["columns"] = [
    {
      title: "Mã",
      dataIndex: "code",
      width: 132,
      render: (value: string) => <span className="font-mono text-xs">{value}</span>,
    },
    {
      title: "Tên",
      dataIndex: "name",
      ellipsis: true,
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    {
      title: "Giảm giá",
      width: 158,
      render: (_, row) => (
        <div>
          <div className="font-semibold">{discountText(row)}</div>
          <div className="text-xs text-slate-500">{enumLabel(DISCOUNT_TYPE_LABELS, row.discountType)}</div>
        </div>
      ),
    },
    {
      title: "Khung thời gian",
      width: 238,
      render: (_, row) => (
        <span className="text-xs">
          {formatDateTimeVi(row.startsAt)} → {formatDateTimeVi(row.endsAt)}
        </span>
      ),
    },
    {
      title: "Kiểu cộng dồn",
      width: 150,
      render: (_, row) => enumLabel(STACKING_LABELS, row.stacking),
    },
    {
      title: "Trạng thái",
      width: 128,
      render: (_, row) => {
        const state = displayStatus(row);
        return <StatusTag status={state.status} label={state.label} />;
      },
    },
    {
      title: "Mẫu xe",
      width: 100,
      render: (_, row) => {
        const count = row.models?.length ?? 0;
        return count === 0 ? "Tất cả" : count.toLocaleString("vi-VN");
      },
    },
    {
      title: "Thao tác",
      width: 210,
      render: (_, row) => (
        <Space wrap size={8}>
          <Button size="small" onClick={() => setDetail(row)} disabled={busyId !== ""}>
            Xem
          </Button>
          {row.status === "ACTIVE" ? (
            <Popconfirm
              title={`Tắt chương trình ${row.code}?`}
              description="Ưu đãi sẽ ngừng áp dụng vào giá xe."
              okText="Tắt"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              onConfirm={() => void setPromotionStatus(row, "DISABLED")}
            >
              <Button size="small" danger loading={busyId === row.id} disabled={busyId !== "" && busyId !== row.id}>
                Tắt
              </Button>
            </Popconfirm>
          ) : (
            <Popconfirm
              title={`Bật chương trình ${row.code}?`}
              description="Ưu đãi chỉ áp dụng trong khung thời gian hiệu lực."
              okText="Bật"
              cancelText="Hủy"
              onConfirm={() => void setPromotionStatus(row, "ACTIVE")}
            >
              <Button size="small" type="primary" loading={busyId === row.id} disabled={busyId !== "" && busyId !== row.id}>
                Bật
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="Chương trình ưu đãi xe"
      extra={
        <Space wrap>
          <Typography.Text type="secondary">
            {loaded ? `${promotions.length} chương trình` : "Đang tải dữ liệu…"}
          </Typography.Text>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setShowForm(true)}
            disabled={!catalogReady}
            loading={!loaded && !catalogReady}
          >
            Tạo mới
          </Button>
        </Space>
      }
    >
      {actionError && (
        <Alert
          type="error"
          showIcon
          closable
          message="Không cập nhật được trạng thái chương trình"
          description={actionError}
          onClose={() => setActionError("")}
          style={{ marginBottom: 12 }}
        />
      )}
      {error && (
        <Alert
          type="error"
          showIcon
          message="Không tải được chương trình ưu đãi"
          description={error}
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
          style={{ marginBottom: 12 }}
        />
      )}
      {catalogError && (
        <Alert
          type="warning"
          showIcon
          message="Không tải được danh mục xe"
          description={
            catalogReady
              ? `${catalogError} Danh sách mẫu xe đang dùng dữ liệu tải trước đó.`
              : `${catalogError} Chức năng tạo chương trình tạm thời bị khóa cho tới khi danh mục tải được.`
          }
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
          style={{ marginBottom: 12 }}
        />
      )}

      <Table<Promotion>
        size="middle"
        rowKey="id"
        loading={!loaded}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        scroll={{ x: 1130 }}
        locale={{
          emptyText: error ? (
            <TableEmpty title="Không có dữ liệu để hiển thị" hint="Nhấn “Thử lại” ở thông báo lỗi phía trên." />
          ) : (
            <TableEmpty
              title="Chưa có chương trình ưu đãi"
              hint="Nhấn “Tạo mới” ở góc trên bên phải để tạo chương trình đầu tiên."
            />
          ),
        }}
        columns={columns}
        dataSource={promotions}
      />

      <Modal
        open={showForm}
        title="Tạo mới chương trình ưu đãi"
        okText="Tạo chương trình"
        cancelText="Hủy"
        confirmLoading={busy}
        cancelButtonProps={{ disabled: busy }}
        closable={!busy}
        onOk={() => void createPromotion()}
        onCancel={() => {
          if (!busy) setShowForm(false);
        }}
        maskClosable={!busy}
        width={840}
      >
        {formError && <Alert type="error" showIcon message={formError} style={{ marginBottom: 16 }} />}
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
              onChange={(value) => setDiscountType(value)}
              options={[
                { label: DISCOUNT_TYPE_LABELS.PERCENTAGE, value: "PERCENTAGE" },
                { label: DISCOUNT_TYPE_LABELS.FIXED, value: "FIXED" },
              ]}
            />
          </Form.Item>
          <Form.Item
            label="Giá trị"
            required
            extra={
              discountType === "PERCENTAGE"
                ? "Tính bằng điểm cơ sở: 1000 = 10%."
                : "Nhập số tiền giảm bằng đồng."
            }
            {...fieldValidation("discountValue")}
          >
            <Input
              id="promotion-discountValue"
              aria-label="Giá trị giảm của chương trình"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={discountValue}
              onChange={(event) => {
                setDiscountValue(event.target.value);
                clearFieldError("discountValue");
              }}
              placeholder={discountType === "PERCENTAGE" ? "1000" : "30000000"}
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

      <Modal
        open={detail !== null}
        title={detail ? `Chi tiết chương trình ${detail.code}` : "Chi tiết chương trình"}
        footer={
          <Button type="primary" onClick={() => setDetail(null)}>
            Đóng
          </Button>
        }
        onCancel={() => setDetail(null)}
        width={760}
      >
        {detail && (
          <>
            <Typography.Paragraph>{detail.description || "—"}</Typography.Paragraph>
            <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered>
              <Descriptions.Item label="Mã">
                <span className="font-mono text-xs">{detail.code}</span>
              </Descriptions.Item>
              <Descriptions.Item label="Tên">{detail.name}</Descriptions.Item>
              <Descriptions.Item label="Loại giảm giá">{enumLabel(DISCOUNT_TYPE_LABELS, detail.discountType)}</Descriptions.Item>
              <Descriptions.Item label="Giá trị">{discountText(detail)}</Descriptions.Item>
              <Descriptions.Item label="Giảm tối đa">
                {detail.maxDiscountVnd == null ? "Không giới hạn" : vnd(detail.maxDiscountVnd)}
              </Descriptions.Item>
              <Descriptions.Item label="Giá xe tối thiểu">{vnd(detail.minVehiclePriceVnd)}</Descriptions.Item>
              <Descriptions.Item label="Bắt đầu">{formatDateTimeVi(detail.startsAt)}</Descriptions.Item>
              <Descriptions.Item label="Kết thúc">{formatDateTimeVi(detail.endsAt)}</Descriptions.Item>
              <Descriptions.Item label="Kiểu cộng dồn">{enumLabel(STACKING_LABELS, detail.stacking)}</Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                {(() => {
                  const state = displayStatus(detail);
                  return <StatusTag status={state.status} label={state.label} />;
                })()}
              </Descriptions.Item>
              <Descriptions.Item label="Mẫu xe áp dụng" span={2}>
                <Space size={6} wrap>
                  {(detail.models ?? []).length === 0 ? (
                    <Tag>Tất cả mẫu xe</Tag>
                  ) : (
                    (detail.models ?? []).map((link) => (
                      <Tag key={link.modelId}>{modelLabelById.get(link.modelId) ?? link.modelId}</Tag>
                    ))
                  )}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="Phiên bản loại trừ" span={2}>
                <Space size={6} wrap>
                  {(detail.excludedTrims ?? []).length === 0 ? (
                    <Typography.Text type="secondary">Không loại trừ phiên bản nào</Typography.Text>
                  ) : (
                    (detail.excludedTrims ?? []).map((link) => (
                      <Tag key={link.trimId}>{trimLabelById.get(link.trimId) ?? link.trimId}</Tag>
                    ))
                  )}
                </Space>
              </Descriptions.Item>
            </Descriptions>
          </>
        )}
      </Modal>
    </Card>
  );
}
