"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
} from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type AdminTradeInRequest = {
  id: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate?: string | null;
  conditionNotes?: string | null;
  photos?: unknown;
  status: string;
  offerVnd?: string | null;
  offerNote?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  user: { id: string; email: string; name: string };
  dealer?: { id: string; name: string; province: string; city: string } | null;
};

type DealerOption = { id: string; name: string; province: string; city: string };

type PatchBody =
  | { action: "ASSIGN_DEALER"; dealerId: string }
  | { action: "START_REVIEW" }
  | { action: "MAKE_OFFER"; offerVnd: string; offerNote?: string }
  | { action: "REJECT"; reason: string };

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "SUBMITTED", label: "Đã gửi" },
  { value: "REVIEWING", label: "Đang thẩm định" },
  { value: "OFFERED", label: "Có báo giá" },
  { value: "ACCEPTED", label: "Đã chấp nhận" },
  { value: "REJECTED", label: "Từ chối" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const STATUS_META: Record<string, { label: string; color: string }> = {
  SUBMITTED: { label: "Đã gửi", color: "gold" },
  REVIEWING: { label: "Đang thẩm định", color: "blue" },
  OFFERED: { label: "Có báo giá", color: "cyan" },
  ACCEPTED: { label: "Đã chấp nhận", color: "green" },
  REJECTED: { label: "Từ chối", color: "red" },
  CANCELLED: { label: "Đã hủy", color: "default" },
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

/** BigInt-safe VND display (money arrives as decimal string). */
function vnd(value: string | null | undefined): string {
  if (!value || !/^-?\d+$/.test(value.trim())) return "—";
  return `${new Intl.NumberFormat("vi-VN").format(BigInt(value.trim()))} ₫`;
}

function photoUrls(row: AdminTradeInRequest): string[] {
  return Array.isArray(row.photos) ? row.photos.filter((url): url is string => typeof url === "string") : [];
}

/** Only http(s) URLs become links; malformed legacy data stays inert text. */
function safeHttpUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

export default function AdminTradeInPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<AdminTradeInRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [dealers, setDealers] = useState<DealerOption[]>([]);
  const [status, setStatus] = useState("");
  const [dealerFilter, setDealerFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AdminTradeInRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<"START_REVIEW" | "MAKE_OFFER" | "REJECT" | "ASSIGN_DEALER">("START_REVIEW");
  const [form] = Form.useForm<{ offerVnd?: number; offerNote?: string; reason?: string; dealerId?: string }>();

  const load = useCallback(async (targetPage: number, signal?: AbortSignal) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ page: String(targetPage), limit: "20" });
      if (status) params.set("status", status);
      if (dealerFilter) params.set("dealerId", dealerFilter);
      const result = await apiFetch<{ data: AdminTradeInRequest[]; meta: { page: number; limit: number; total: number; pages: number } }>(
        `/admin/trade-in-requests?${params}`,
        { token: token(), signal },
      );
      if (signal?.aborted) return;
      setRows(Array.isArray(result.data) ? result.data : []);
      setTotal(Number(result.meta?.total ?? 0));
    } catch (e) {
      if (signal?.aborted) return;
      setError(apiErrorMessageVi(e));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [status, dealerFilter]);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<DealerOption[]>("/admin/dealers", { token: token(), signal: controller.signal })
      .then((dealerList) => {
        if (!controller.signal.aborted) setDealers(Array.isArray(dealerList) ? dealerList : []);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(page, controller.signal);
    return () => controller.abort();
  }, [load, page]);

  function openReview(row: AdminTradeInRequest) {
    setSelected(row);
    setAction(row.status === "SUBMITTED" ? "START_REVIEW" : row.status === "REVIEWING" ? "MAKE_OFFER" : "START_REVIEW");
    form.resetFields();
  }

  async function submitReview(values: { offerVnd?: number; offerNote?: string; reason?: string; dealerId?: string }) {
    if (!selected) return;
    let body: PatchBody;
    if (action === "START_REVIEW") body = { action: "START_REVIEW" };
    else if (action === "MAKE_OFFER") {
      if (values.offerVnd === undefined || values.offerVnd === null) {
        void message.error("Nhập số tiền báo giá.");
        return;
      }
      body = { action: "MAKE_OFFER", offerVnd: String(Math.trunc(values.offerVnd)), ...(values.offerNote?.trim() ? { offerNote: values.offerNote.trim() } : {}) };
    } else if (action === "REJECT") {
      if (!values.reason?.trim()) {
        void message.error("Nhập lý do từ chối.");
        return;
      }
      body = { action: "REJECT", reason: values.reason.trim() };
    } else {
      if (!values.dealerId) {
        void message.error("Chọn showroom nhận định giá.");
        return;
      }
      body = { action: "ASSIGN_DEALER", dealerId: values.dealerId };
    }
    setBusy(true);
    try {
      await apiFetch(`/admin/trade-in-requests/${selected.id}`, { method: "PATCH", token: token(), body: JSON.stringify(body) });
      void message.success("Đã cập nhật yêu cầu định giá.");
      setSelected(null);
      await load(page);
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Định giá thu cũ đổi mới" styles={{ body: { paddingTop: 12 } }}>
      {error ? <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} /> : null}
      <Space wrap style={{ marginBottom: 12 }}>
        <Select
          aria-label="Lọc trạng thái"
          value={status}
          onChange={(value) => {
            setPage(1);
            setStatus(value);
          }}
          options={STATUS_FILTERS}
          style={{ width: 180 }}
        />
        <Select
          aria-label="Lọc showroom"
          value={dealerFilter}
          onChange={(value) => {
            setPage(1);
            setDealerFilter(value);
          }}
          options={[{ value: "", label: "Tất cả showroom" }, ...dealers.map((d) => ({ value: d.id, label: `${d.name} (${d.province})` }))]}
          style={{ width: 320 }}
          showSearch
          optionFilterProp="label"
        />
        <Button onClick={() => void load(page)} loading={loading}>
          Tải lại
        </Button>
      </Space>
      <Table<AdminTradeInRequest>
        rowKey="id"
        loading={loading}
        dataSource={rows}
        pagination={{ current: page, pageSize: 20, total, showSizeChanger: false, onChange: (next) => setPage(next) }}
        scroll={{ x: 1100 }}
        locale={{ emptyText: <TableEmpty title="Chưa có yêu cầu định giá nào" hint="Khách gửi yêu cầu từ trang đổi xe cũ sẽ xuất hiện ở đây." /> }}
        columns={[
          {
            title: "Khách hàng",
            render: (_, row) => (
              <div>
                <div className="font-semibold">{row.user?.name ?? "—"}</div>
                <div className="text-xs text-[#8a919e]">{row.user?.email ?? ""}</div>
              </div>
            ),
          },
          {
            title: "Showroom",
            render: (_, row) =>
              row.dealer ? (
                <div>
                  <div>{row.dealer.name}</div>
                  <div className="text-xs text-[#8a919e]">{row.dealer.city}</div>
                </div>
              ) : (
                <Tag>Chưa gán</Tag>
              ),
          },
          {
            title: "Xe",
            render: (_, row) => (
              <div>
                <div className="font-medium">
                  {row.brand} {row.model} ({row.year})
                </div>
                <div className="text-xs text-[#8a919e]">
                  {row.mileageKm.toLocaleString("vi-VN")} km{row.plate ? ` · ${row.plate}` : ""}
                </div>
              </div>
            ),
          },
          { title: "Ảnh", render: (_, row) => photoUrls(row).length },
          {
            title: "Trạng thái",
            render: (_, row) => {
              const meta = STATUS_META[row.status] ?? { label: row.status, color: "default" };
              return <Tag color={meta.color}>{meta.label}</Tag>;
            },
          },
          { title: "Báo giá", render: (_, row) => vnd(row.offerVnd) },
          { title: "Ngày gửi", width: 150, render: (_, row) => new Date(row.createdAt).toLocaleString("vi-VN") },
          {
            title: "",
            width: 110,
            render: (_, row) => (
              <Button size="small" type="primary" onClick={() => openReview(row)}>
                Xử lý
              </Button>
            ),
          },
        ]}
      />
      <Modal
        title={selected ? `Yêu cầu định giá · ${selected.brand} ${selected.model}` : "Xử lý"}
        open={selected !== null}
        onCancel={() => setSelected(null)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        okText="Lưu"
        cancelText="Hủy"
        width={640}
        destroyOnHidden
      >
        {selected && (
          <>
            <Descriptions size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Khách hàng">{selected.user?.name} ({selected.user?.email})</Descriptions.Item>
              <Descriptions.Item label="Showroom">{selected.dealer?.name ?? "Chưa gán"}</Descriptions.Item>
              <Descriptions.Item label="Xe">
                {selected.brand} {selected.model} ({selected.year}) · {selected.mileageKm.toLocaleString("vi-VN")} km
                {selected.plate ? ` · ${selected.plate}` : ""}
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                <Tag color={STATUS_META[selected.status]?.color ?? "default"}>{STATUS_META[selected.status]?.label ?? selected.status}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Tình trạng xe" span={2}>{selected.conditionNotes ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Ảnh" span={2}>
                {photoUrls(selected).map((url) =>
                  safeHttpUrl(url) ? (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="mr-3 text-[#3b9dff] hover:underline">
                      Ảnh
                    </a>
                  ) : (
                    <span key={url} className="mr-3 text-[#8a919e]">không hợp lệ</span>
                  ),
                )}
                {photoUrls(selected).length === 0 && "—"}
              </Descriptions.Item>
              {selected.rejectionReason ? <Descriptions.Item label="Lý do từ chối" span={2}>{selected.rejectionReason}</Descriptions.Item> : null}
            </Descriptions>
            <Form form={form} layout="vertical" onFinish={submitReview} preserve={false}>
              <Form.Item label="Hành động">
                <Select
                  value={action}
                  onChange={(value) => setAction(value)}
                  options={[
                    { value: "ASSIGN_DEALER", label: "Gán showroom" },
                    { value: "START_REVIEW", label: "Bắt đầu thẩm định" },
                    { value: "MAKE_OFFER", label: "Gửi báo giá" },
                    { value: "REJECT", label: "Từ chối" },
                  ]}
                />
              </Form.Item>
              {action === "ASSIGN_DEALER" && (
                <Form.Item name="dealerId" label="Showroom nhận định giá" rules={[{ required: true, message: "Chọn showroom" }]}>
                  <Select
                    showSearch
                    optionFilterProp="label"
                    options={dealers.map((d) => ({ value: d.id, label: `${d.name} (${d.province} - ${d.city})` }))}
                    placeholder="Chọn showroom"
                  />
                </Form.Item>
              )}
              {action === "MAKE_OFFER" && (
                <>
                  <Form.Item name="offerVnd" label="Số tiền báo giá (VND)" rules={[{ required: true, message: "Nhập số tiền báo giá" }]}>
                    <InputNumber min={1000} max={Number.MAX_SAFE_INTEGER} precision={0} className="w-full" placeholder="VD: 150000000" />
                  </Form.Item>
                  <Form.Item name="offerNote" label="Ghi chú báo giá">
                    <Input.TextArea maxLength={1000} rows={2} placeholder="Điều kiện áp dụng báo giá..." />
                  </Form.Item>
                </>
              )}
              {action === "REJECT" && (
                <Form.Item name="reason" label="Lý do từ chối" rules={[{ required: true, message: "Nhập lý do từ chối" }]}>
                  <Input.TextArea maxLength={1000} rows={2} placeholder="Lý do gửi cho khách hàng..." />
                </Form.Item>
              )}
            </Form>
          </>
        )}
      </Modal>
    </Card>
  );
}
