"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Space, Switch, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { SyncOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { invalidateFeatureFlags } from "@/lib/feature-flags";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

const token = () => localStorage.getItem(STORAGE_KEYS.token);

type FeatureFlag = {
  key: string;
  enabled: boolean;
  description: string | null;
  updatedAt: string;
};

type RagStatus = {
  documents: Array<{ sourceType: string; count: number }>;
  chunks: number;
  lastSyncedAt: string | null;
  fullSyncAt: string | null;
};

const SOURCE_LABELS: Record<string, string> = {
  cms: "Trang CMS",
  vehicle: "Dòng xe",
  builtin: "Nội dung gốc",
};

const formatDate = (value: string | null) => (value ? new Date(value).toLocaleString("vi-VN") : "—");

export default function AdminFeatureFlagsPage() {
  const { message } = App.useApp();
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [status, setStatus] = useState<RagStatus | null>(null);
  const [statusError, setStatusError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);
  const [reindexing, setReindexing] = useState(false);

  const load = useCallback(async () => {
    setError("");
    // Hai nguồn độc lập: chỉ mục lỗi không được khoá luôn bảng cờ — đây chính
    // là màn hình dùng để tắt RAG_CHAT_ENABLED khi truy xuất có sự cố.
    const [rowsResult, ragResult] = await Promise.allSettled([
      apiFetch<FeatureFlag[]>("/admin/feature-flags", { token: token() }),
      apiFetch<RagStatus>("/admin/rag/status", { token: token() }),
    ]);
    const failures: string[] = [];
    if (rowsResult.status === "fulfilled") {
      setFlags(Array.isArray(rowsResult.value) ? rowsResult.value : []);
    } else {
      failures.push("cờ tính năng");
    }
    if (ragResult.status === "fulfilled") {
      setStatus(ragResult.value);
      setStatusError("");
    } else {
      failures.push("trạng thái chỉ mục");
      setStatusError(apiErrorMessageVi(ragResult.reason));
    }
    if (failures.length > 0) setError(`Không tải được: ${failures.join(", ")}.`);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  async function toggleFlag(flag: FeatureFlag, enabled: boolean) {
    setToggling(flag.key);
    setError("");
    try {
      await apiFetch(`/admin/feature-flags/${flag.key}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ enabled }),
      });
      // Refetch so enabled/updatedAt always match what the server actually stored.
      invalidateFeatureFlags();
      await load();
      void message.success(`${flag.key} → ${enabled ? "Đang bật" : "Đã tắt"}`);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setToggling(null);
    }
  }

  async function reindex() {
    setReindexing(true);
    setError("");
    try {
      const next = await apiFetch<RagStatus>("/admin/rag/reindex", { method: "POST", token: token(), timeoutMs: 60_000 });
      setStatus(next);
      void message.success("Đã dựng lại chỉ mục kiến thức.");
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setReindexing(false);
    }
  }

  const columns: TableProps<FeatureFlag>["columns"] = [
    {
      title: "Khóa",
      dataIndex: "key",
      render: (value: string) => <span className="font-mono text-xs">{value}</span>,
    },
    { title: "Mô tả", dataIndex: "description", ellipsis: true },
    {
      title: "Trạng thái",
      dataIndex: "enabled",
      width: 120,
      render: (value: boolean, row: FeatureFlag) => (
        <Switch
          checked={value}
          checkedChildren="Bật"
          unCheckedChildren="Tắt"
          loading={toggling === row.key}
          disabled={toggling !== null && toggling !== row.key}
          onChange={(checked) => void toggleFlag(row, checked)}
          aria-label={`Bật tắt ${row.key}`}
        />
      ),
    },
    {
      title: "Cập nhật",
      dataIndex: "updatedAt",
      width: 170,
      render: (value: string) => formatDate(value),
    },
  ];

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      {error ? <Alert type="error" showIcon title={error} /> : null}

      <Card title="Chỉ mục tri thức truy xuất" size="small" extra={<Button icon={<SyncOutlined />} loading={reindexing} onClick={() => void reindex()}>Dựng lại</Button>}>
        {status ? (
          <Space orientation="vertical" size={4}>
            <Space wrap size={8}>
              {status.documents.map((entry) => (
                <span key={entry.sourceType} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
                  <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.04em] text-[#8a919e]">
                    {SOURCE_LABELS[entry.sourceType] ?? entry.sourceType}
                  </span>
                  <strong className="text-[13px] font-semibold leading-[18px] text-[#d4e4fa]">{entry.count.toLocaleString("vi-VN")}</strong>
                </span>
              ))}
              <span className="inline-flex items-center gap-2 rounded-full border border-[#3b9dff]/25 bg-[#3b9dff]/10 px-3 py-1.5">
                <span className="text-[11px] font-medium uppercase leading-[14px] tracking-[0.04em] text-[#a2c9ff]">Đoạn truy xuất</span>
                <strong className="text-[13px] font-semibold leading-[18px] text-[#d4e4fa]">{status.chunks.toLocaleString("vi-VN")}</strong>
              </span>
            </Space>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Đồng bộ gần nhất: {formatDate(status.lastSyncedAt)}
            </Typography.Text>
          </Space>
        ) : statusError ? (
          <Typography.Text type="secondary">Không tải được trạng thái chỉ mục: {statusError}</Typography.Text>
        ) : (
          <Typography.Text type="secondary">Đang tải trạng thái chỉ mục…</Typography.Text>
        )}
      </Card>

      <Card title="Cờ tính năng" size="small">
        <Table<FeatureFlag>
          rowKey="key"
          size="small"
          loading={!loaded}
          columns={columns}
          dataSource={flags}
          pagination={false}
          locale={{
            emptyText: loaded ? <TableEmpty title="Chưa có cờ tính năng nào" hint="Chạy pnpm db:seed để tạo các cờ mặc định." /> : undefined,
          }}
        />
      </Card>
    </Space>
  );
}
