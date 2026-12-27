"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Form, Input, Modal, Popconfirm, Space, Table } from "antd";
import { EditOutlined, PlusOutlined } from "@ant-design/icons";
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
  vrUrl?: string | null;
};

type DealerFormValues = {
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
  vrUrl?: string;
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);

export default function AdminDealersPage() {
  const { message } = App.useApp();
  const [rows, setRows] = useState<Dealer[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Dealer | null>(null);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm<DealerFormValues>();
  const [editForm] = Form.useForm<DealerFormValues>();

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

  async function createDealer(values: DealerFormValues) {
    setBusy(true);
    try {
      await apiFetch("/admin/dealers", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          name: values.name,
          province: values.province,
          city: values.city,
          address: values.address,
          phone: values.phone,
          ...(values.vrUrl?.trim() ? { vrUrl: values.vrUrl.trim() } : {}),
        }),
      });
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

  function openEdit(dealer: Dealer) {
    setEditing(dealer);
    editForm.setFieldsValue({
      name: dealer.name,
      province: dealer.province,
      city: dealer.city,
      address: dealer.address,
      phone: dealer.phone,
      vrUrl: dealer.vrUrl ?? "",
    });
  }

  async function saveEdit(values: DealerFormValues) {
    if (!editing) return;
    setBusy(true);
    try {
      // Empty vrUrl is sent explicitly so the API clears the field (null).
      await apiFetch(`/admin/dealers/${editing.id}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({
          name: values.name,
          province: values.province,
          city: values.city,
          address: values.address,
          phone: values.phone,
          vrUrl: values.vrUrl?.trim() ?? "",
        }),
      });
      void message.success("Đã cập nhật showroom.");
      setEditing(null);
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

  const vrUrlField = (extra?: string) => (
    <Form.Item
      name="vrUrl"
      label="Đường dẫn showroom VR"
      extra={extra ?? "Đường dẫn nhúng trong công cụ Showroom VR, ví dụ /vr/<id-showroom> hoặc URL https bên ngoài. Để trống để xóa."}
      rules={[{ pattern: /^(|\/(?!\/)[^\s]*|https:\/\/[^\s]+)$/, message: "Chỉ nhận đường dẫn nội bộ (/vr/...) hoặc URL https:// hợp lệ" }]}
    >
      <Input maxLength={500} placeholder="/vr/dealer-hcm" allowClear />
    </Form.Item>
  );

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
      {error ? <Alert type="error" title={error} showIcon style={{ marginBottom: 16 }} /> : null}
      <Table<Dealer>
        rowKey="id"
        loading={loading}
        dataSource={rows}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        scroll={{ x: 900 }}
        locale={{ emptyText: <TableEmpty title="Chưa có showroom nào" hint="Tạo showroom đầu tiên để gán xe và lịch lái thử." /> }}
        columns={[
          { title: "Tên", dataIndex: "name" },
          { title: "Tỉnh/TP", dataIndex: "province", width: 140 },
          { title: "Địa chỉ", dataIndex: "address" },
          { title: "Điện thoại", dataIndex: "phone", width: 140 },
          {
            title: "Showroom VR",
            dataIndex: "vrUrl",
            width: 110,
            render: (value?: string | null) =>
              value ? (
                <a href={value} target="_blank" rel="noopener noreferrer" className="text-[#3b9dff] hover:underline">
                  Mở VR 360°
                </a>
              ) : (
                <span className="text-[#8a919e]">—</span>
              ),
          },
          {
            title: "Trạng thái",
            dataIndex: "status",
            width: 130,
            render: (value: string) => <StatusDotChip status={value} label={value === "ACTIVE" ? "Hoạt động" : "Tạm ngưng"} />,
          },
          {
            title: "",
            width: 190,
            render: (_, dealer) => (
              <Space size={8}>
                <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(dealer)}>
                  Sửa
                </Button>
                {dealer.status === "ACTIVE" ? (
                  <Popconfirm
                    title="Tạm ngưng showroom?"
                    description="Showroom ngừng nhận đơn mới và xe tồn kho không còn hiển thị cho khách."
                    okText="Tạm ngưng"
                    cancelText="Hủy"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => void flipStatus(dealer)}
                  >
                    <Button size="small" danger>
                      Tạm ngưng
                    </Button>
                  </Popconfirm>
                ) : (
                  <Button size="small" onClick={() => void flipStatus(dealer)}>
                    Mở lại
                  </Button>
                )}
              </Space>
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
            <Form.Item name="city" label="Quận/Huyện" rules={[{ required: true, message: "Nhập quận/huyện" }]} style={{ width: "50%" }}>
              <Input maxLength={120} />
            </Form.Item>
          </Space.Compact>
          <Form.Item name="address" label="Địa chỉ" rules={[{ required: true, message: "Nhập địa chỉ" }]}>
            <Input maxLength={300} />
          </Form.Item>
          <Form.Item name="phone" label="Điện thoại" rules={[{ required: true, message: "Nhập số điện thoại" }]}>
            <Input maxLength={40} />
          </Form.Item>
          {vrUrlField("Tùy chọn. Để trống để dùng liên kết mặc định khi tạo, hoặc nhập sau bằng nút Sửa.")}
        </Form>
      </Modal>
      <Modal
        title={editing ? `Sửa showroom: ${editing.name}` : "Sửa showroom"}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => editForm.submit()}
        confirmLoading={busy}
        okText="Lưu"
        cancelText="Hủy"
        destroyOnHidden
      >
        <Form form={editForm} layout="vertical" onFinish={saveEdit} preserve={false}>
          <Form.Item name="name" label="Tên showroom" rules={[{ required: true, message: "Nhập tên showroom" }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Space.Compact block>
            <Form.Item name="province" label="Tỉnh/Thành phố" rules={[{ required: true, message: "Nhập tỉnh/thành" }]} style={{ width: "50%", marginRight: 8 }}>
              <Input maxLength={120} />
            </Form.Item>
            <Form.Item name="city" label="Quận/Huyện" rules={[{ required: true, message: "Nhập quận/huyện" }]} style={{ width: "50%" }}>
              <Input maxLength={120} />
            </Form.Item>
          </Space.Compact>
          <Form.Item name="address" label="Địa chỉ" rules={[{ required: true, message: "Nhập địa chỉ" }]}>
            <Input maxLength={300} />
          </Form.Item>
          <Form.Item name="phone" label="Điện thoại" rules={[{ required: true, message: "Nhập số điện thoại" }]}>
            <Input maxLength={40} />
          </Form.Item>
          {vrUrlField()}
        </Form>
      </Modal>
    </Card>
  );
}
