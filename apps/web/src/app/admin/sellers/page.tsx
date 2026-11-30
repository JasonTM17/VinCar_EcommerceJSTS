"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Select, Space, Table, Tag, Typography } from "antd";
import type { TableProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type Seller = {
  id: string;
  email: string;
  name: string;
  role: string;
  dealer: { id: string; name: string } | null;
  createdAt: string;
};

type Dealer = { id: string; name: string; province?: string };

const token = () => localStorage.getItem("autonova_token");

export default function AdminSellers() {
  const { message } = App.useApp();
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [dealerId, setDealerId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [showSellerForm, setShowSellerForm] = useState(false);
  /** Email của người bán vừa tạo — được làm nổi bật ở đầu danh sách. */
  const [highlightEmail, setHighlightEmail] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [s, d] = await Promise.all([
        apiFetch<Seller[]>("/admin/sellers", { token: token() }),
        apiFetch<Dealer[]>("/dealers"),
      ]);
      setSellers(Array.isArray(s) ? s : []);
      setDealers(Array.isArray(d) ? d : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  useEffect(() => {
    if (notice) void message.success(notice);
  }, [notice, message]);

  async function createSeller() {
    if (!email.trim() || !name.trim() || !dealerId) {
      setError("Vui lòng nhập email, tên và chọn đại lý cho người bán.");
      return;
    }
    if (password.length < 8) {
      setError("Mật khẩu phải có tối thiểu 8 ký tự.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/sellers", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          email: email.trim(),
          password,
          name: name.trim(),
          dealerId,
        }),
      });
      setNotice(`Đã tạo người bán ${email.trim()}.`);
      setHighlightEmail(email.trim());
      setEmail("");
      setPassword("");
      setName("");
      setDealerId("");
      setShowSellerForm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Người bán vừa tạo luôn nổi ở đầu danh sách (giữ thứ tự gốc của phần còn lại).
  const orderedSellers = [...sellers].sort((a, b) => {
    if (a.email === highlightEmail) return -1;
    if (b.email === highlightEmail) return 1;
    return 0;
  });

  const sellerColumns: TableProps<Seller>["columns"] = [
    {
      title: "ID",
      dataIndex: "id",
      render: (value: string) => <span className="font-mono text-xs text-slate-500">{value.slice(-8)}</span>,
    },
    { title: "Email", dataIndex: "email" },
    {
      title: "Tên",
      dataIndex: "name",
      render: (value: string, s) => (
        <Space size={8} wrap>
          <span className="font-semibold">{value}</span>
          {s.email === highlightEmail && <Tag color="green">Mới</Tag>}
        </Space>
      ),
    },
    {
      title: "Đại lý",
      render: (_, s) => s.dealer?.name ?? <Typography.Text type="secondary">—</Typography.Text>,
    },
    {
      title: "Ngày tạo",
      dataIndex: "createdAt",
      render: (value: string) => <span className="text-xs">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon message={error} />}
      <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 0 }}>Quản lý người bán</Typography.Title>

      <Card
        title="Người bán"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded ? `${sellers.length} người bán` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowSellerForm(true)}>
              Tạo mới
            </Button>
          </Space>
        }
      >
        <Table<Seller>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 760 }}
          rowClassName={(record) => (record.email === highlightEmail ? "bg-emerald-50/70" : "")}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có người bán"
                hint="Nhấn “Tạo mới” ở góc trên bên phải để thêm người bán đầu tiên cho đại lý của bạn."
              />
            ),
          }}
          columns={sellerColumns}
          dataSource={orderedSellers}
        />
        <Modal
          open={showSellerForm}
          title="Tạo mới người bán"
          okText="Tạo người bán"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createSeller()}
          onCancel={() => setShowSellerForm(false)}
          width={720}
        >
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Người bán mới đăng nhập bằng email và mật khẩu dưới đây
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Email">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seller@autonova.vn"
              />
            </Form.Item>
            <Form.Item label="Mật khẩu" extra="Mật khẩu tối thiểu 8 ký tự.">
              <Input
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 8 ký tự"
              />
            </Form.Item>
            <Form.Item label="Tên">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nguyễn Văn A" />
            </Form.Item>
            <Form.Item label="Đại lý">
              <Select
                loading={!loaded}
                value={dealerId}
                onChange={(value) => setDealerId(value)}
                options={[{ label: "— Chọn đại lý —", value: "" }, ...dealers.map((d) => ({ label: d.name, value: d.id }))]}
              />
            </Form.Item>
          </Form>
        </Modal>
      </Card>
    </div>
  );
}
