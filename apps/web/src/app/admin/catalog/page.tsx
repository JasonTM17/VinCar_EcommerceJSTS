"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableProps } from "antd";
import { BgColorsOutlined, PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type TrimColor = { id: string; name: string; hex: string; surchargeVnd: string };
type TrimOption = { id: string; name: string; priceVnd: string };
type Trim = {
  id: string;
  name: string;
  basePriceVnd: string;
  rangeKm: number;
  batteryKwh?: string | null;
  colors: TrimColor[];
  options: TrimOption[];
};
type Model = {
  id: string;
  brandId: string;
  name: string;
  slug: string;
  category: string;
  seats: number;
  powertrain: string;
  status: string;
  brand: { name: string };
  trims: Trim[];
};

const token = () => localStorage.getItem(STORAGE_KEYS.token);
const vnd = (value: string | number) => `${Number(value).toLocaleString("vi-VN")} ₫`;

export default function AdminCatalog() {
  const { message } = App.useApp();
  const [models, setModels] = useState<Model[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");

  // Modal states
  const [showModelModal, setShowModelModal] = useState(false);
  const [showTrimModal, setShowTrimModal] = useState(false);
  const [trimFeatureModal, setTrimFeatureModal] = useState<{ trim: Trim; modelName: string } | null>(null);
  const [editTrim, setEditTrim] = useState<{ trim: Trim; modelName: string } | null>(null);
  const [editTrimName, setEditTrimName] = useState("");
  const [editTrimPrice, setEditTrimPrice] = useState("");
  const [editTrimRange, setEditTrimRange] = useState("0");
  const [editColor, setEditColor] = useState<{ color: TrimColor; trimId: string } | null>(null);
  const [editColorName, setEditColorName] = useState("");
  const [editColorHex, setEditColorHex] = useState("#003F87");
  const [editColorSurcharge, setEditColorSurcharge] = useState("0");

  // Create model form
  const [brandId, setBrandId] = useState("");
  const [modelName, setModelName] = useState("");
  const [modelSlug, setModelSlug] = useState("");
  const [category, setCategory] = useState("SUV");
  const [seats, setSeats] = useState(5);
  const [powertrain, setPowertrain] = useState("Điện");

  // Create trim form
  const [trimModelId, setTrimModelId] = useState("");
  const [trimName, setTrimName] = useState("");
  const [trimPrice, setTrimPrice] = useState("699000000");
  const [rangeKm, setRangeKm] = useState(420);
  const [batteryKwh, setBatteryKwh] = useState("");

  // Color & option form
  const [colorName, setColorName] = useState("");
  const [colorHex, setColorHex] = useState("#003F87");
  const [colorSurcharge, setColorSurcharge] = useState("0");
  const [optionName, setOptionName] = useState("");
  const [optionPrice, setOptionPrice] = useState("15000000");

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await apiFetch<{ data: Model[] }>("/admin/catalog/vehicles?pageSize=100", { token: token() });
      setModels(Array.isArray(data.data) ? data.data : []);
      const firstBrand = data.data[0]?.brandId;
      if (firstBrand) setBrandId((prev) => prev || firstBrand);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createModel() {
    if (!brandId || !modelName.trim() || !modelSlug.trim()) {
      void message.error("Vui lòng nhập đầy đủ tên và đường dẫn của mẫu xe.");
      return;
    }
    setBusy(true);
    try {
      const created = await apiFetch<Model>("/admin/catalog/vehicle-models", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          brandId,
          name: modelName.trim(),
          slug: modelSlug.trim(),
          category,
          seats: Number(seats),
          powertrain: powertrain.trim() || "Điện",
        }),
      });
      void message.success(`Đã tạo mẫu xe ${created.name}.`);
      setModelName("");
      setModelSlug("");
      setShowModelModal(false);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function createTrim() {
    if (!trimModelId || !trimName.trim() || !trimPrice.trim()) {
      void message.error("Vui lòng chọn mẫu xe, tên phiên bản và giá niêm yết.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch<{ id: string }>(`/admin/catalog/vehicle-models/${trimModelId}/trims`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          name: trimName.trim(),
          basePriceVnd: trimPrice.trim(),
          rangeKm: Number(rangeKm),
          ...(batteryKwh.trim() ? { batteryKwh: batteryKwh.trim() } : {}),
        }),
      });
      void message.success(`Đã thêm phiên bản ${trimName.trim()}.`);
      setTrimName("");
      setBatteryKwh("");
      setShowTrimModal(false);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  function openTrimEditor(trim: Trim, modelName: string) {
    setEditTrim({ trim, modelName });
    setEditTrimName(trim.name);
    setEditTrimPrice(String(trim.basePriceVnd));
    setEditTrimRange(String(trim.rangeKm));
  }

  async function saveTrimEditor() {
    if (!editTrim) return;
    if (!editTrimName.trim() || !editTrimPrice.trim()) {
      void message.error("Vui lòng nhập tên phiên bản và giá niêm yết.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/admin/catalog/trims/${editTrim.trim.id}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({
          name: editTrimName.trim(),
          basePriceVnd: editTrimPrice.trim(),
          rangeKm: Number(editTrimRange),
        }),
      });
      void message.success(`Đã cập nhật phiên bản ${editTrimName.trim()}.`);
      setEditTrim(null);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  function openColorEditor(color: TrimColor, trimId: string) {
    setEditColor({ color, trimId });
    setEditColorName(color.name);
    setEditColorHex(color.hex);
    setEditColorSurcharge(String(color.surchargeVnd));
  }

  async function saveColorEditor() {
    if (!editColor) return;
    if (!editColorName.trim()) {
      void message.error("Vui lòng nhập tên màu.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/admin/catalog/colors/${editColor.color.id}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({
          name: editColorName.trim(),
          hex: editColorHex,
          surchargeVnd: editColorSurcharge.trim() || "0",
        }),
      });
      void message.success(`Đã cập nhật màu ${editColorName.trim()}.`);
      setEditColor(null);
      setTrimFeatureModal(null);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function addColor() {
    if (!trimFeatureModal || !colorName.trim()) {
      void message.error("Vui lòng nhập tên màu sơn.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/admin/catalog/trims/${trimFeatureModal.trim.id}/colors`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          name: colorName.trim(),
          hex: colorHex.trim() || "#003F87",
          surchargeVnd: colorSurcharge.trim() || "0",
        }),
      });
      void message.success(`Đã thêm màu ${colorName.trim()}.`);
      setColorName("");
      setColorSurcharge("0");
      setTrimFeatureModal(null);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function addOption() {
    if (!trimFeatureModal || !optionName.trim()) {
      void message.error("Vui lòng nhập tên phụ kiện / tùy chọn.");
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/admin/catalog/trims/${trimFeatureModal.trim.id}/options`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          name: optionName.trim(),
          priceVnd: optionPrice.trim() || "0",
        }),
      });
      void message.success(`Đã thêm tùy chọn ${optionName.trim()}.`);
      setOptionName("");
      setTrimFeatureModal(null);
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(id: string, status: "PUBLISHED" | "ARCHIVED") {
    setBusyId(id);
    try {
      await apiFetch(`/admin/catalog/vehicle-models/${id}`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      void message.success(status === "ARCHIVED" ? "Đã lưu trữ mẫu xe." : "Đã khôi phục hiển thị mẫu xe.");
      await load();
    } catch (e) {
      void message.error(apiErrorMessageVi(e));
    } finally {
      setBusyId("");
    }
  }

  const columns: TableProps<Model>["columns"] = [
    {
      title: "Mẫu xe",
      render: (_, m) => (
        <div>
          <span className="font-semibold text-[#d4e4fa]">
            {m.brand.name} {m.name}
          </span>
          <div className="font-mono text-xs text-[#8a919e]">/{m.slug}</div>
        </div>
      ),
    },
    {
      title: "Phân khúc",
      render: (_, m) => (
        <Space size={6} wrap>
          <Tag>{{ SUV: "SUV", Sedan: "Xe sedan", Coupe: "Xe coupe", MPV: "Xe đa dụng", Mini: "Xe mini", Van: "Xe van", Hatchback: "Xe hatchback" }[m.category] ?? m.category}</Tag>
          <span className="text-xs text-[#c0c7d4]">{m.seats} chỗ</span>
        </Space>
      ),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      render: (value: string) => <StatusDotChip status={value} />,
    },
    {
      title: "Phiên bản & Giá niêm yết",
      render: (_, m) =>
        m.trims.length === 0 ? (
          <Typography.Text type="secondary">Chưa có phiên bản</Typography.Text>
        ) : (
          <div className="space-y-1.5">
            {m.trims.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-[#010f1f]/50 px-2.5 py-1.5 text-xs">
                <div>
                  <span className="font-semibold text-[#d4e4fa]">{t.name}</span>{" "}
                  <span className="font-semibold text-[#a2c9ff]">{vnd(t.basePriceVnd)}</span>{" "}
                  <span className="text-[#c0c7d4]">· {t.rangeKm} km</span>
                  <span className="ml-2 text-[#8a919e]">
                    ({t.colors.length} màu, {t.options.length} tùy chọn)
                  </span>
                </div>
                <Button
                  size="small"
                  icon={<BgColorsOutlined />}
                  onClick={() => setTrimFeatureModal({ trim: t, modelName: m.name })}
                >
                  Màu / Phụ kiện
                </Button>
                <Button size="small" onClick={() => openTrimEditor(t, m.name)}>
                  Sửa giá
                </Button>
              </div>
            ))}
          </div>
        ),
    },
    {
      title: "Thao tác",
      width: 180,
      render: (_, m) => (
        <Space size={8} wrap>
          <Button size="small" href={`/vehicles/${m.slug}`} target="_blank" rel="noopener noreferrer">
            Xem
          </Button>
          {m.status !== "ARCHIVED" ? (
            <Popconfirm
              title={`Lưu trữ mẫu xe ${m.name}?`}
              description="Mẫu xe lưu trữ sẽ ẩn khỏi trang cửa hàng công khai."
              okText="Lưu trữ"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              onConfirm={() => void updateStatus(m.id, "ARCHIVED")}
            >
              <Button size="small" danger loading={busyId === m.id}>
                Lưu trữ
              </Button>
            </Popconfirm>
          ) : (
            <Button size="small" type="primary" loading={busyId === m.id} onClick={() => void updateStatus(m.id, "PUBLISHED")}>
              Mở bán lại
            </Button>
          )}
        </Space>
      ),
    },
  ];

  const modalTrim = trimFeatureModal?.trim ?? null;

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon title={error} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Quản lý danh mục xe
          </Typography.Title>
          <Typography.Text type="secondary">
            Quản lý mẫu xe đang mở bán, phiên bản pin, màu ngoại thất và phụ kiện tùy chọn.
          </Typography.Text>
        </div>
        <Space wrap>
          <Button icon={<PlusOutlined />} onClick={() => setShowTrimModal(true)} disabled={models.length === 0}>
            Thêm phiên bản
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowModelModal(true)}>
            Thêm mẫu xe
          </Button>
        </Space>
      </div>

      <Card
        title="Danh sách mẫu xe"
        extra={
          <Typography.Text type="secondary">
            {loaded ? `${models.length} mẫu xe` : "Đang tải dữ liệu…"}
          </Typography.Text>
        }
      >
        <Table<Model>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 920 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có mẫu xe nào"
                hint="Nhấn “Thêm mẫu xe” ở góc trên bên phải để thêm dòng xe đầu tiên."
              />
            ),
          }}
          columns={columns}
          dataSource={models}
        />
      </Card>

      <Modal
        open={showModelModal}
        title="Thêm mẫu xe mới"
        okText="Tạo mẫu xe"
        cancelText="Hủy"
        confirmLoading={busy}
        onOk={() => void createModel()}
        onCancel={() => setShowModelModal(false)}
        width={640}
      >
        <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label="Tên mẫu xe">
            <Input aria-label="Tên mẫu xe" value={modelName} onChange={(e) => setModelName(e.target.value)} placeholder="Vd: LV-Sport GT" />
          </Form.Item>
          <Form.Item label="Đường dẫn URL">
            <Input aria-label="Đường dẫn URL của mẫu xe" value={modelSlug} onChange={(e) => setModelSlug(e.target.value)} placeholder="Vd: lv-sport-gt" />
          </Form.Item>
          <Form.Item label="Phân khúc">
            <Select
              aria-label="Phân khúc xe"
              value={category}
              onChange={(val) => setCategory(val)}
              options={[
                { label: "SUV", value: "SUV" },
                { label: "Xe sedan", value: "Sedan" },
                { label: "Xe coupe", value: "Coupe" },
                { label: "Xe đa dụng", value: "MPV" },
                { label: "Xe mini", value: "Mini" },
                { label: "Xe van", value: "Van" },
                { label: "Xe hatchback", value: "Hatchback" },
              ]}
            />
          </Form.Item>
          <Form.Item label="Số chỗ ngồi">
            <InputNumber aria-label="Số chỗ ngồi" min={2} max={16} value={seats} onChange={(val) => setSeats(Number(val ?? 5))} className="w-full" />
          </Form.Item>
          <Form.Item label="Hệ truyền động" className="sm:col-span-2">
            <Input aria-label="Hệ truyền động" value={powertrain} onChange={(e) => setPowertrain(e.target.value)} placeholder="Điện" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={showTrimModal}
        title="Thêm phiên bản xe"
        okText="Tạo phiên bản"
        cancelText="Hủy"
        confirmLoading={busy}
        onOk={() => void createTrim()}
        onCancel={() => setShowTrimModal(false)}
        width={640}
      >
        <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label="Mẫu xe" className="sm:col-span-2">
            <Select
              aria-label="Chọn mẫu xe"
              placeholder="Chọn mẫu xe"
              value={trimModelId || undefined}
              onChange={(val) => setTrimModelId(val)}
              options={models.map((m) => ({ label: `${m.brand.name} ${m.name}`, value: m.id }))}
            />
          </Form.Item>
          <Form.Item label="Tên phiên bản">
            <Input aria-label="Tên phiên bản xe" value={trimName} onChange={(e) => setTrimName(e.target.value)} placeholder="Vd: Plus AWD" />
          </Form.Item>
          <Form.Item label="Giá niêm yết (₫)">
            <Input aria-label="Giá niêm yết phiên bản" type="number" min={0} value={trimPrice} onChange={(e) => setTrimPrice(e.target.value)} />
          </Form.Item>
          <Form.Item label="Tầm di chuyển (km)">
            <InputNumber aria-label="Tầm di chuyển theo km" min={50} value={rangeKm} onChange={(val) => setRangeKm(Number(val ?? 400))} className="w-full" />
          </Form.Item>
          <Form.Item label="Dung lượng pin (kWh)">
            <Input aria-label="Dung lượng pin" value={batteryKwh} onChange={(e) => setBatteryKwh(e.target.value)} placeholder="Vd: 75.30 (không bắt buộc)" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!editTrim}
        title={editTrim ? `Sửa phiên bản · ${editTrim.modelName}` : "Sửa phiên bản"}
        okText="Lưu thay đổi"
        cancelText="Hủy"
        confirmLoading={busy}
        onOk={() => void saveTrimEditor()}
        onCancel={() => setEditTrim(null)}
        width={560}
      >
        <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label="Tên phiên bản" className="sm:col-span-2">
            <Input aria-label="Tên phiên bản cần sửa" value={editTrimName} onChange={(e) => setEditTrimName(e.target.value)} />
          </Form.Item>
          <Form.Item label="Giá niêm yết (₫)">
            <Input aria-label="Giá niêm yết cần sửa" type="number" min={0} value={editTrimPrice} onChange={(e) => setEditTrimPrice(e.target.value)} />
          </Form.Item>
          <Form.Item label="Tầm di chuyển (km)">
            <Input aria-label="Tầm di chuyển cần sửa" type="number" min={1} value={editTrimRange} onChange={(e) => setEditTrimRange(e.target.value)} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!trimFeatureModal}
        title={trimFeatureModal ? `Thêm màu sơn & phụ kiện · ${trimFeatureModal.modelName} (${trimFeatureModal.trim.name})` : ""}
        footer={null}
        onCancel={() => setTrimFeatureModal(null)}
        width={640}
      >
        <div className="space-y-6">
          <Card size="small" title="Thêm màu ngoại thất">
            <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-3">
              <Form.Item label="Tên màu">
                <Input aria-label="Tên màu ngoại thất" value={colorName} onChange={(e) => setColorName(e.target.value)} placeholder="Xanh Lạc Việt" />
              </Form.Item>
              <Form.Item label="Mã màu HEX">
                <Input aria-label="Mã màu ngoại thất" type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} />
              </Form.Item>
              <Form.Item label="Phụ phí (₫)">
                <Input aria-label="Phụ phí màu ngoại thất" type="number" min={0} value={colorSurcharge} onChange={(e) => setColorSurcharge(e.target.value)} />
              </Form.Item>
            </Form>
            <Button type="primary" loading={busy} onClick={() => void addColor()}>
              Lưu màu ngoại thất
            </Button>
          </Card>

          <Card size="small" title="Thêm gói phụ kiện / tùy chọn">
            <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2">
              <Form.Item label="Tên phụ kiện">
                <Input aria-label="Tên phụ kiện" value={optionName} onChange={(e) => setOptionName(e.target.value)} placeholder="Trần kính toàn cảnh" />
              </Form.Item>
              <Form.Item label="Đơn giá (₫)">
                <Input aria-label="Đơn giá phụ kiện" type="number" min={0} value={optionPrice} onChange={(e) => setOptionPrice(e.target.value)} />
              </Form.Item>
            </Form>
            <Button type="primary" loading={busy} onClick={() => void addOption()}>
              Lưu gói phụ kiện
            </Button>
          </Card>

          <Card size="small" title="Màu ngoại thất hiện có">
            {!modalTrim || modalTrim.colors.length === 0 ? (
              <Typography.Text type="secondary">Chưa có màu nào.</Typography.Text>
            ) : (
              <div className="space-y-1.5">
                {modalTrim.colors.map((color) => (
                  <div key={color.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 px-2.5 py-1.5 text-xs">
                    <span>
                      <span className="font-semibold">{color.name}</span>
                      <span className="ml-2 text-[#8a919e]">+{vnd(color.surchargeVnd)}</span>
                    </span>
                    <Button size="small" onClick={() => openColorEditor(color, modalTrim.id)}>
                      Sửa
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </Modal>

      <Modal
        open={!!editColor}
        title={editColor ? `Sửa màu · ${editColor.color.name}` : "Sửa màu"}
        okText="Lưu thay đổi"
        cancelText="Hủy"
        confirmLoading={busy}
        onOk={() => void saveColorEditor()}
        onCancel={() => setEditColor(null)}
        width={520}
      >
        <Form layout="vertical" className="grid gap-x-4 sm:grid-cols-2">
          <Form.Item label="Tên màu">
            <Input aria-label="Tên màu cần sửa" value={editColorName} onChange={(e) => setEditColorName(e.target.value)} />
          </Form.Item>
          <Form.Item label="Mã màu HEX">
            <Input aria-label="Mã màu cần sửa" type="color" value={editColorHex} onChange={(e) => setEditColorHex(e.target.value)} />
          </Form.Item>
          <Form.Item label="Phụ phí (₫)" className="sm:col-span-2">
            <Input aria-label="Phụ phí màu cần sửa" type="number" min={0} value={editColorSurcharge} onChange={(e) => setEditColorSurcharge(e.target.value)} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
