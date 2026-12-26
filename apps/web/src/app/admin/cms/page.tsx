"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, Card, Form, Input, Modal, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { EditOutlined, EyeOutlined, PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { AdminCmsPageSummary } from "@/lib/cms";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type ListResponse = { data: AdminCmsPageSummary[]; meta: { total: number; page: number; limit?: number; pages: number } };

const PAGE_SIZE = 10;

function token() {
  return localStorage.getItem(STORAGE_KEYS.token);
}

export default function AdminCmsPages() {
  const router = useRouter();
  const { message } = App.useApp();
  const [pages, setPages] = useState<AdminCmsPageSummary[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, page: 1, pages: 1 });
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // Server-side pagination: the API returns one page plus meta { total, page, pages }.
      const response = await apiFetch<ListResponse>(
        `/admin/cms/pages?page=${page}&limit=${PAGE_SIZE}`,
        { token: token() },
      );
      setPages(Array.isArray(response.data) ? response.data : []);
      setMeta({
        total: Number(response.meta?.total ?? 0),
        page: Number(response.meta?.page ?? page),
        pages: Number(response.meta?.pages ?? 1),
      });
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createPage() {
    const trimmedSlug = slug.trim();
    const trimmedTitle = title.trim();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(trimmedSlug) || !trimmedTitle) {
      void message.error("Đường dẫn chỉ gồm chữ thường, số và dấu gạch ngang (vd: uu-dai-thang-12), và tiêu đề không được trống.");
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetch<AdminCmsPageSummary>("/admin/cms/pages", {
        method: "POST",
        token: token(),
        body: JSON.stringify({ slug: trimmedSlug, title: trimmedTitle, blocks: [] }),
      });
      void message.success(`Đã tạo trang ${created.title}.`);
      setShowCreateModal(false);
      router.push(`/admin/cms/${created.id}`);
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
      setSaving(false);
    }
  }

  const columns: TableProps<AdminCmsPageSummary>["columns"] = [
    {
      title: "Trang",
      dataIndex: "title",
      render: (value: string) => <span className="font-semibold text-[#d4e4fa]">{value}</span>,
    },
    {
      title: "Đường dẫn",
      dataIndex: "slug",
      render: (value: string) => <span className="font-mono text-xs text-[#8a919e]">/cms/{value}</span>,
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: string) => <StatusDotChip status={value} />,
    },
    {
      title: "Bản đã xuất bản",
      dataIndex: "publishedVersion",
      render: (value: number | null) => (value ? `v${value}` : "—"),
    },
    {
      title: "Cập nhật",
      dataIndex: "updatedAt",
      render: (value: string) => <span className="text-xs text-[#8a919e]">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
    {
      title: "Thao tác",
      align: "right",
      render: (_, page) => (
        <Space size={8}>
          <Button size="small" icon={<EditOutlined />} href={`/admin/cms/${page.id}`}>
            Sửa
          </Button>
          {page.status === "PUBLISHED" && (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<EyeOutlined />}
              href={`/cms/${page.slug}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Xem
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon title={error} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Quản lý nội dung CMS
          </Typography.Title>
          <Typography.Text type="secondary">
            Biên tập trang landing page, tin tức &amp; chiến dịch với lịch sử phiên bản và xuất bản trực tiếp.
          </Typography.Text>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowCreateModal(true)}>
          Tạo trang mới
        </Button>
      </div>

      <Card
        title="Danh sách trang CMS"
        extra={
          <Typography.Text type="secondary">
            {loading ? "Đang tải dữ liệu…" : `${meta.total} trang`}
          </Typography.Text>
        }
      >
        <Table<AdminCmsPageSummary>
          size="middle"
          rowKey="id"
          loading={loading}
          pagination={{
            current: meta.page,
            pageSize: PAGE_SIZE,
            total: meta.total,
            hideOnSinglePage: true,
            onChange: (nextPage) => setPage(nextPage),
          }}
          scroll={{ x: 760 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có trang CMS"
                hint="Nhấn “Tạo trang mới” ở góc trên bên phải để biên tập trang nội dung đầu tiên."
              />
            ),
          }}
          columns={columns}
          dataSource={pages}
        />
      </Card>

      <Modal
        open={showCreateModal}
        title="Tạo trang CMS mới"
        okText="Tạo trang"
        cancelText="Hủy"
        confirmLoading={saving}
        onOk={() => void createPage()}
        onCancel={() => setShowCreateModal(false)}
      >
        <Form layout="vertical">
          <Form.Item label="Đường dẫn URL" extra="Chỉ dùng chữ thường không dấu, số và dấu gạch ngang (vd: uu-dai-xanh).">
            <Input
              aria-label="Đường dẫn URL trang CMS"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder="uu-dai-thang-12"
            />
          </Form.Item>
          <Form.Item label="Tiêu đề trang">
            <Input aria-label="Tiêu đề trang CMS" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Chương trình ưu đãi mới" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
