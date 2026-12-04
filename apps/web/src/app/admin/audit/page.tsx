"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Card, Table, Tag, Typography } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type AuditLogRow = {
  id: string;
  actorId: string | null;
  action: string;
  resource: string;
  resourceId: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
};

const token = () => localStorage.getItem("autonova_token");

const ACTION_COLORS: Record<string, string> = {
  CREATED: "green",
  STATUS: "gold",
  ALLOCATED: "blue",
};

function actionColor(action: string): string {
  for (const [key, color] of Object.entries(ACTION_COLORS)) {
    if (action.includes(key)) return color;
  }
  return "default";
}

export default function AdminAuditPage() {
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await apiFetch<AuditLogRow[]>("/admin/audit-logs", { token: token() });
      setRows(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card title="Nhật ký quản trị" styles={{ body: { paddingTop: 12 } }}>
      {error ? <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} /> : null}
      <Table<AuditLogRow>
        rowKey="id"
        loading={loading}
        dataSource={rows}
        pagination={{ pageSize: 25, showSizeChanger: false }}
        locale={{ emptyText: <TableEmpty title="Chưa có sự kiện nào" hint="Các thao tác quản trị sẽ xuất hiện tại đây." /> }}
        columns={[
          {
            title: "Thời gian",
            dataIndex: "createdAt",
            width: 180,
            render: (value: string) => new Date(value).toLocaleString("vi-VN"),
          },
          {
            title: "Hành động",
            dataIndex: "action",
            width: 220,
            render: (value: string) => <Tag color={actionColor(value)}>{value}</Tag>,
          },
          { title: "Đối tượng", dataIndex: "resource", width: 130 },
          {
            title: "Mã",
            dataIndex: "resourceId",
            width: 200,
            render: (value: string | null) => (value ? <Typography.Text code copyable={{ text: value }}>{value.slice(0, 12)}…</Typography.Text> : "—"),
          },
          {
            title: "Chi tiết",
            dataIndex: "meta",
            render: (value: Record<string, unknown> | null) =>
              value ? <Typography.Text type="secondary">{JSON.stringify(value)}</Typography.Text> : "—",
          },
        ]}
      />
    </Card>
  );
}
