"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Space, Table } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type Dealer = {
  id: string;
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
  status: string;
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

export default function AdminDealersPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<Dealer[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await apiFetch<Dealer[]>("/admin/dealers", { token: token() });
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

  async function createDealer(values: { name: string; province: string; city: string; address: string; phone: string }) {
    setBusy(true);
    try {
      await apiFetch("/admin/dealers", { method: "POST", token: token(), body: JSON.stringify(values) });
      void message.success("Đã tạo showroom mới.");
      setShowCreate(false);
      form.resetFields();
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function flipStatus(dealer: Dealer) {
    const next = dealer.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    try {
      await apiFetch(`/admin/dealers/${dealer.id}/status`, { method: "PATCH", token: token(), body: JSON.stringify({ status: next }) });
      void message.success(next === "ACTIVE" ? "Đã mở lại showroom." : "Đã tạm ngưng showroom.");
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    }
  }

  return (
    <Card
      title="Showroom đại lý"
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowCreate(true)}>
          Thêm showroom
        </Button>
      }
      styles={{ body: { paddingTop: 12 } }}
    >
      {error ? <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} /> : null}
      <Table<Dealer>
        rowKey="id"
        loading={loading}
        dataSource={rows}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 760 }}
        locale={{ emptyText: <TableEmpty title="Chưa có showroom nào" hint="Tạo showroom đầu tiên để gán xe và lịch lái thử." /> }}
        columns={[
          { title: "Tên", dataIndex: "name" },
          { title: "Tỉnh/TP", dataIndex: "province", width: 140 },
          { title: "Địa chỉ", dataIndex: "address" },
          { title: "Điện thoại", dataIndex: "phone", width: 140 },
          {
            title: "Trạng thái",
            dataIndex: "status",
            width: 130,
            render: (value: string) => <StatusDotChip status={value} label={value === "ACTIVE" ? "Hoạt động" : "Tạm ngưng"} />,
          },
          {
            title: "",
            width: 140,
            render: (_, dealer) => (
              <Button size="small" onClick={() => void flipStatus(dealer)}>
                {dealer.status === "ACTIVE" ? "Tạm ngưng" : "Mở lại"}
              </Button>
            ),
          },
        ]}
      />
      <Modal
        title="Thêm showroom"
        open={showCreate}
        onCancel={() => setShowCreate(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        okText="Tạo"
        cancelText="Hủy"
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={createDealer} preserve={false}>
          <Form.Item name="name" label="Tên showroom" rules={[{ required: true, message: "Nhập tên showroom" }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Space.Compact block>
            <Form.Item name="province" label="Tỉnh/Thành phố" rules={[{ required: true, message: "Nhập tỉnh/thành" }]} style={{ width: "50%", marginRight: 8 }}>
              <Input maxLength={120} />
            </Form.Item>
            <Form.Item name="city" label="Quận/Thành phố" rules={[{ required: true, message: "Nhập quận/thành phố" }]} style={{ width: "50%" }}>
              <Input maxLength={120} />
            </Form.Item>
          </Space.Compact>
          <Form.Item name="address" label="Địa chỉ" rules={[{ required: true, message: "Nhập địa chỉ" }]}>
            <Input maxLength={300} />
          </Form.Item>
          <Form.Item name="phone" label="Điện thoại" rules={[{ required: true, message: "Nhập số điện thoại" }]}>
            <Input maxLength={40} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
