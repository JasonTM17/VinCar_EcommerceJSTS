"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Select, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { BarChartOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { ModalFormError } from "@/components/admin/antd/ModalFormError";
import { CockpitKpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";

type Seller = {
  id: string;
  email: string;
  name: string;
  role: string;
  dealer: { id: string; name: string } | null;
  createdAt: string;
};

type Dealer = { id: string; name: string; province?: string };

const token = () => localStorage.getItem(STORAGE_KEYS.token);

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
  const [searchText, setSearchText] = useState("");
  const [filterDealerId, setFilterDealerId] = useState("");
  /** Thư điện tử của người bán vừa tạo — được làm nổi bật ở đầu danh sách. */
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
      setError(apiErrorMessageVi(e));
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
      setError("Vui lòng nhập thư điện tử, tên và chọn đại lý cho người bán.");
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
      setError(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  // Người bán vừa tạo luôn nổi ở đầu danh sách (giữ thứ tự gốc của phần còn lại).
  const q = searchText.trim().toLowerCase();
  const orderedSellers = [...sellers]
    .filter((s) => {
      if (filterDealerId && s.dealer?.id !== filterDealerId) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.dealer?.name ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.email === highlightEmail) return -1;
      if (b.email === highlightEmail) return 1;
      return 0;
    });

  const coveredDealerCount = new Set(sellers.map((s) => s.dealer?.id).filter(Boolean)).size;

  const sellerColumns: TableProps<Seller>["columns"] = [
    {
      title: "ID",
      dataIndex: "id",
      render: (value: string) => <span className="font-mono text-xs text-[#8a919e]">{value.slice(-8)}</span>,
    },
    { title: "Thư điện tử", dataIndex: "email" },
    {
      title: "Tên",
      dataIndex: "name",
      render: (value: string, s) => (
        <Space size={8} wrap>
          <span className="font-semibold">{value}</span>
          {s.email === highlightEmail && <StatusDotChip status="ACTIVE" label="Mới" />}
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
    {
      title: "Hiệu suất Showroom",
      render: (_, s) =>
        s.dealer?.id ? (
          <Button size="small" icon={<BarChartOutlined />} href={`/seller?dealerId=${encodeURIComponent(s.dealer.id)}`}>
            Xem KPI bán hàng
          </Button>
        ) : (
          <Typography.Text type="secondary">—</Typography.Text>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon title={error} />}
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>Quản lý đội ngũ bán hàng &amp; Showroom</Typography.Title>

      {loaded && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Tổng quan đội ngũ bán hàng">
          <CockpitKpiCard title="Tổng tài khoản người bán" value={sellers.length} sparkline="none" />
          <CockpitKpiCard title="Showroom có nhân sự phụ trách" value={`${coveredDealerCount}/${dealers.length}`} sparkline="none" />
          <CockpitKpiCard title="Kết quả đang hiển thị" value={orderedSellers.length} sparkline="none" />
        </section>
      )}

      <Card
        title="Người bán"
        extra={
          <Space wrap>
            <Input.Search
              enterButton={<><span className="sr-only">Tìm kiếm</span><SearchOutlined aria-hidden="true" /></>}
              aria-label="Tìm kiếm người bán"
              allowClear
              placeholder="Tìm tên, thư điện tử hoặc showroom..."
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              style={{ width: 220 }}
            />
            <Select
              aria-label="Lọc theo showroom"
              value={filterDealerId}
              onChange={(v) => setFilterDealerId(v)}
              style={{ minWidth: 200 }}
              options={[{ label: "Tất cả Showroom", value: "" }, ...dealers.map((d) => ({ label: d.name, value: d.id }))]}
            />
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { setError(""); setShowSellerForm(true); }}>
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
          rowClassName={(record) => (record.email === highlightEmail ? "bg-[#34d399]/10" : "")}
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
          <ModalFormError message={error} />
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Người bán mới đăng nhập bằng thư điện tử và mật khẩu dưới đây
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Thư điện tử">
              <Input
                aria-label="Thư điện tử người bán"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nguoiban@lacviet-ev.vn"
              />
            </Form.Item>
            <Form.Item label="Mật khẩu" extra="Mật khẩu tối thiểu 8 ký tự.">
              <Input
                aria-label="Mật khẩu người bán"
                type="password"
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tối thiểu 8 ký tự"
              />
            </Form.Item>
            <Form.Item label="Tên">
              <Input aria-label="Tên người bán" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nguyễn Văn A" />
            </Form.Item>
            <Form.Item label="Đại lý">
              <Select
                aria-label="Đại lý của người bán"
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
