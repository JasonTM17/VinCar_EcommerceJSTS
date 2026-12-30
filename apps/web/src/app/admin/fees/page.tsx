"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Select, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { ModalFormError } from "@/components/admin/antd/ModalFormError";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { formatVnd, shortDateTimeVi } from "@/lib/admin-finance-insights";

type FeeRule = {
  id: string;
  province: string;
  category: string;
  feeType: "REGISTRATION" | "PLATE" | "OTHER";
  amountVnd: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: "ACTIVE" | "SCHEDULED" | "EXPIRED";
  createdAt: string;
};

const FEE_TYPES: Array<{ value: FeeRule["feeType"]; label: string }> = [
  { value: "REGISTRATION", label: "Lệ phí trước bạ" },
  { value: "PLATE", label: "Lệ phí cấp biển số" },
  { value: "OTHER", label: "Phí bảo trì đường bộ, đăng kiểm & TNDS" },
];
const FEE_TYPE_LABEL: Record<string, string> = Object.fromEntries(FEE_TYPES.map((item) => [item.value, item.label]));
const STATUS_META: Record<FeeRule["status"], { tone: string; label: string }> = {
  ACTIVE: { tone: "ACTIVE", label: "Đang hiệu lực" },
  SCHEDULED: { tone: "PENDING", label: "Sắp hiệu lực" },
  EXPIRED: { tone: "EXPIRED", label: "Hết hiệu lực" },
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export default function AdminFeesPage() {
  const { message } = App.useApp();
  const [rules, setRules] = useState<FeeRule[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [province, setProvince] = useState("");
  const [category, setCategory] = useState("ALL");
  const [feeType, setFeeType] = useState<FeeRule["feeType"]>("REGISTRATION");
  const [amount, setAmount] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [effectiveTo, setEffectiveTo] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await apiFetch<FeeRule[]>("/admin/on-road-fee-rules", { token: token() });
      setRules(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditingId(null);
    setProvince("");
    setCategory("ALL");
    setFeeType("REGISTRATION");
    setAmount("");
    const nowLocal = toDateTimeLocal(new Date().toISOString());
    setEffectiveFrom(nowLocal);
    setEffectiveTo("");
    setError("");
    setModalOpen(true);
  }

  function openEdit(row: FeeRule) {
    setEditingId(row.id);
    setProvince(row.province);
    setCategory(row.category);
    setFeeType(row.feeType);
    setAmount(row.amountVnd);
    setEffectiveFrom(toDateTimeLocal(row.effectiveFrom));
    setEffectiveTo(toDateTimeLocal(row.effectiveTo));
    setError("");
    setModalOpen(true);
  }

  async function save() {
    if (!province.trim() || amount.trim() === "" || !/^\d+$/.test(amount.trim()) || !effectiveFrom) {
      setError("Vui lòng nhập tỉnh/thành, số tiền hợp lệ và thời điểm bắt đầu hiệu lực.");
      return;
    }
    const fromIso = localInputToIso(effectiveFrom);
    const toIso = effectiveTo ? localInputToIso(effectiveTo) : null;
    if (!fromIso || (effectiveTo && !toIso)) {
      setError("Thời gian hiệu lực không hợp lệ.");
      return;
    }
    if (toIso && new Date(toIso) <= new Date(fromIso)) {
      setError("Thời điểm kết thúc hiệu lực phải sau thời điểm bắt đầu.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (editingId) {
        await apiFetch(`/admin/on-road-fee-rules/${editingId}`, {
          method: "PATCH",
          token: token(),
          body: JSON.stringify({
            amountVnd: amount.trim(),
            effectiveFrom: fromIso,
            effectiveTo: toIso,
          }),
        });
        void message.success("Đã cập nhật quy tắc phí lăn bánh.");
      } else {
        await apiFetch("/admin/on-road-fee-rules", {
          method: "POST",
          token: token(),
          body: JSON.stringify({
            province: province.trim(),
            category: category.trim().toUpperCase() || "ALL",
            feeType,
            amountVnd: amount.trim(),
            effectiveFrom: fromIso,
            ...(toIso ? { effectiveTo: toIso } : {}),
          }),
        });
        void message.success("Đã tạo quy tắc phí lăn bánh.");
      }
      setModalOpen(false);
      await load();
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  const columns: TableProps<FeeRule>["columns"] = [
    {
      title: "Tỉnh / thành",
      dataIndex: "province",
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    {
      title: "Phân khúc",
      dataIndex: "category",
      width: 110,
      render: (value: string) => (value === "ALL" ? "Tất cả" : value),
    },
    { title: "Loại phí", dataIndex: "feeType", render: (value: string) => FEE_TYPE_LABEL[value] ?? value },
    {
      title: "Số tiền",
      dataIndex: "amountVnd",
      align: "right",
      render: (value: string) => <span className="tabular-nums font-semibold">{formatVnd(value)}</span>,
    },
    {
      title: "Hiệu lực từ",
      dataIndex: "effectiveFrom",
      render: (value: string) => <span className="text-xs">{shortDateTimeVi(value)}</span>,
    },
    {
      title: "Đến",
      dataIndex: "effectiveTo",
      render: (value: string | null) => <span className="text-xs">{value ? shortDateTimeVi(value) : "Không giới hạn"}</span>,
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: FeeRule["status"]) => {
        const meta = STATUS_META[value] ?? { tone: value, label: value };
        return <StatusDotChip status={meta.tone} label={meta.label} />;
      },
    },
    {
      title: "Thao tác",
      width: 90,
      render: (_, row) => (
        <Button size="small" onClick={() => openEdit(row)}>
          Sửa
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Typography.Title level={2} style={{ margin: 0 }}>
          Thuế &amp; phí lăn bánh
        </Typography.Title>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          Thêm quy tắc
        </Button>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          closable
          onClose={() => setError("")}
          action={
            !loaded ? (
              <Button size="small" onClick={() => void load()}>
                Thử lại
              </Button>
            ) : undefined
          }
        />
      )}

      <Card
        title="Bảng phí theo tỉnh/thành"
        extra={<Typography.Text type="secondary">{loaded ? `${rules.length} quy tắc` : "Đang tải dữ liệu…"}</Typography.Text>}
      >
        <Typography.Paragraph type="secondary" style={{ marginTop: 0, fontSize: 12 }}>
          Quy tắc có hiệu lực được cộng dồn theo tỉnh, phân khúc và loại phí để tính chi phí lăn bánh. Khoảng hiệu lực của
          cùng một loại phí không được chồng lấn; hãy đặt ngày kết thúc cho quy tắc cũ trước khi thêm quy tắc mới.
        </Typography.Paragraph>
        <Table<FeeRule>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 960 }}
          columns={columns}
          dataSource={rules}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có quy tắc phí"
                hint="Nhấn “Thêm quy tắc” để cấu hình lệ phí trước bạ, biển số và phí bắt buộc."
              />
            ),
          }}
        />
      </Card>

      <Modal
        open={modalOpen}
        title={editingId ? "Sửa quy tắc phí" : "Thêm quy tắc phí"}
        okText={editingId ? "Lưu" : "Tạo"}
        cancelText="Hủy"
        confirmLoading={busy}
        onOk={() => void save()}
        onCancel={() => setModalOpen(false)}
        width={640}
      >
        <ModalFormError message={error} />
        <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label="Tỉnh / thành" required>
            <Input
              aria-label="Tỉnh thành áp dụng phí"
              value={province}
              disabled={Boolean(editingId)}
              onChange={(e) => setProvince(e.target.value)}
              placeholder="Ho Chi Minh"
            />
          </Form.Item>
          <Form.Item label="Phân khúc xe">
            <Input
              aria-label="Phân khúc xe áp dụng phí"
              value={category}
              disabled={Boolean(editingId)}
              onChange={(e) => setCategory(e.target.value.toUpperCase())}
              placeholder="ALL"
            />
          </Form.Item>
          <Form.Item label="Loại phí" required>
            <Select
              aria-label="Loại phí lăn bánh"
              value={feeType}
              disabled={Boolean(editingId)}
              onChange={(value) => setFeeType(value)}
              options={FEE_TYPES}
            />
          </Form.Item>
          <Form.Item label="Số tiền (₫)" required>
            <Input
              aria-label="Số tiền phí lăn bánh"
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="10000000"
            />
          </Form.Item>
          <Form.Item label="Hiệu lực từ" required>
            <Input
              aria-label="Thời điểm bắt đầu hiệu lực"
              type="datetime-local"
              value={effectiveFrom}
              onChange={(e) => setEffectiveFrom(e.target.value)}
            />
          </Form.Item>
          <Form.Item label="Hiệu lực đến (để trống = không giới hạn)">
            <Input
              aria-label="Thời điểm kết thúc hiệu lực"
              type="datetime-local"
              value={effectiveTo}
              onChange={(e) => setEffectiveTo(e.target.value)}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
