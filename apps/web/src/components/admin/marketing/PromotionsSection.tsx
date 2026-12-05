"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, App, Button, Card, Descriptions, Modal, Popconfirm, Space, Table, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { StatusTag } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import {
  DISCOUNT_TYPE_LABELS,
  STACKING_LABELS,
  modelDisplayName,
  PromotionFormModal,
  type CatalogModel,
  type Promotion,
} from "./PromotionFormModal";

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

type FormSession = {
  mode: "create" | "edit";
  promotion: Promotion | null;
};

export function PromotionsSection() {
  const { message } = App.useApp();
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [catalogReady, setCatalogReady] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [formSession, setFormSession] = useState<FormSession | null>(null);
  const [detail, setDetail] = useState<Promotion | null>(null);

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

  /**
   * Edit merges the server-returned row straight into the table — what the
   * admin sees is exactly what the API persisted, never a client-side echo.
   * Create reloads because list ordering is server-side createdAt-desc.
   */
  function handleSaved(saved: Promotion, mode: "create" | "edit") {
    setFormSession(null);
    if (mode === "edit") {
      setPromotions((previous) => previous.map((row) => (row.id === saved.id ? { ...row, ...saved } : row)));
      setDetail((previous) => (previous && previous.id === saved.id ? { ...previous, ...saved } : previous));
      return;
    }
    void load();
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
      width: 268,
      render: (_, row) => (
        <Space wrap size={8}>
          <Button size="small" onClick={() => setDetail(row)} disabled={busyId !== ""}>
            Xem
          </Button>
          <Button size="small" onClick={() => setFormSession({ mode: "edit", promotion: row })} disabled={busyId !== "" || !catalogReady}>
            Sửa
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
            onClick={() => setFormSession({ mode: "create", promotion: null })}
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
        scroll={{ x: 1190 }}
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

      <PromotionFormModal
        open={formSession !== null}
        mode={formSession?.mode ?? "create"}
        initial={formSession?.promotion ?? null}
        models={models}
        catalogReady={catalogReady}
        onClose={() => setFormSession(null)}
        onSaved={handleSaved}
      />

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
