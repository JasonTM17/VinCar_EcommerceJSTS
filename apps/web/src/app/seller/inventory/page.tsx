"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Row, Skeleton, Statistic, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import { apiFetch, type Vehicle } from "@/lib/api";
import { getDisplayVehicleName } from "@/lib/car-assets";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  formatDateTime,
  sellerToken,
  shortId,
  statusTag,
  useSellerDealerScope,
} from "@/app/seller/_shared";

type VehicleUnitRow = {
  id: string;
  vin: string | null;
  status: string;
  modelId: string;
  createdAt: string;
};

type InventoryResponse = {
  byStatus: Array<{ status: string; count: number }>;
  units: VehicleUnitRow[];
};

/** Every status a VehicleUnit can carry, so the summary never bites on a 0. */
const UNIT_STATUSES: Array<{ status: string; label: string; hint: string }> = [
  { status: "IN_STOCK", label: "Trong kho", hint: "Sẵn sàng giao ngay" },
  { status: "IN_TRANSIT", label: "Đang vận chuyển", hint: "Trên đường về đại lý" },
  { status: "PREORDER", label: "Đặt trước", hint: "Xe theo lô đặt trước" },
  { status: "RESERVED", label: "Đã giữ chỗ", hint: "Khách đã cọc, chờ phân bổ" },
  { status: "ALLOCATED", label: "Đã phân bổ", hint: "Gắn với một đơn hàng" },
  { status: "SOLD", label: "Đã bán", hint: "Hoàn tất bàn giao" },
];

const STATUS_LABEL = new Map(UNIT_STATUSES.map((row) => [row.status, row.label]));

const UNIT_COLUMNS = (modelName: (modelId: string) => string): TableColumnsType<VehicleUnitRow> => [
  {
    title: "Mã xe",
    dataIndex: "id",
    key: "id",
    render: (id: string) => <Typography.Text code>{shortId(id)}</Typography.Text>,
  },
  {
    title: "VIN",
    dataIndex: "vin",
    key: "vin",
    render: (vin: string | null) => (vin ? <Typography.Text code>{vin}</Typography.Text> : "—"),
  },
  {
    title: "Mẫu xe",
    dataIndex: "modelId",
    key: "modelId",
    render: (modelId: string) => modelName(modelId),
  },
  {
    title: "Trạng thái",
    dataIndex: "status",
    key: "status",
    render: (status: string) => (
      <span className="inline-flex items-center gap-1.5">
        {statusTag(status)}
        {!STATUS_LABEL.has(status) && (
          <Typography.Text type="secondary" style={{ fontSize: 11 }}>
            {status}
          </Typography.Text>
        )}
      </span>
    ),
  },
  {
    title: "Ngày nhập",
    dataIndex: "createdAt",
    key: "createdAt",
    render: (value: string) => formatDateTime(value),
  },
];

export default function SellerInventoryPage() {
  return (
    <SellerGuard>
      <SellerInventoryContent />
    </SellerGuard>
  );
}

function SellerInventoryContent() {
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [data, setData] = useState<InventoryResponse | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleReferenceError, setVehicleReferenceError] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    setVehicleReferenceError("");
    try {
      const [inventory, vehicleList] = await Promise.all([
        apiFetch<InventoryResponse>(buildSellingPath("/selling/inventory", scopeDealerId), { token: sellerToken() }),
        apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
          .then((res) => res.data ?? [])
          .catch((err) => {
            setVehicleReferenceError(apiErrorMessageVi(err));
            return [] as Vehicle[];
          }),
      ]);
      setData(inventory);
      setVehicles(vehicleList);
    } catch (e) {
      setError(apiErrorMessageVi(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const nameByModelId = new Map(vehicles.map((v) => [v.id, getDisplayVehicleName(v.slug, v.name)]));
  const modelName = (modelId: string) => nameByModelId.get(modelId) ?? shortId(modelId);

  const counts = new Map((data?.byStatus ?? []).map((row) => [row.status, row.count]));
  const totalUnits = (data?.byStatus ?? []).reduce((sum, row) => sum + row.count, 0);
  const sellable = (counts.get("IN_STOCK") ?? 0) + (counts.get("IN_TRANSIT") ?? 0);

  const exportCsv = () => {
    if (!data) return;
    downloadCsvFile(
      `lacviet-ton-kho-${scopeDealerId ?? "seller"}.csv`,
      ["Ma_Xe", "VIN", "Mau_Xe", "Trang_Thai", "Ngay_Nhap"],
      data.units.map((u) => [u.id, u.vin ?? "", modelName(u.modelId), u.status, u.createdAt]),
    );
  };

  if (isSellerScopeBlocked(scope)) {
    return (
      <div className="space-y-6">
        <DealerScopeGate scope={scope} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 4 }}>
            Tồn kho &amp; VIN theo đại lý
          </Typography.Title>
          <Typography.Text type="secondary">
            {totalUnits.toLocaleString("vi-VN")} xe trong hệ thống · {sellable.toLocaleString("vi-VN")} xe có thể bán
            ngay (trong kho + đang vận chuyển).
          </Typography.Text>
        </div>
        <Button icon={<DownloadOutlined />} onClick={exportCsv} disabled={!data || data.units.length === 0}>
          Xuất CSV ({data?.units.length ?? 0})
        </Button>
      </div>

      <DealerScopeGate scope={scope} />

      {error && <Alert type="error" showIcon message={error} />}
      {vehicleReferenceError && (
        <Alert
          type="warning"
          showIcon
          message="Không tải được tên mẫu xe tham chiếu."
          description={vehicleReferenceError}
          action={<Button size="small" onClick={() => void load()}>Thử lại</Button>}
        />
      )}

      {loading && !data ? (
        <Card>
          <Skeleton active paragraph={{ rows: 5 }} />
        </Card>
      ) : (
        <>
          <Row gutter={[16, 16]}>
            {UNIT_STATUSES.map((row) => (
              <Col xs={24} sm={12} lg={8} key={row.status}>
                <Card size="small">
                  <Statistic
                    title={
                      <span className="inline-flex items-center gap-2">
                        {statusTag(row.status)}
                        <span>{row.label}</span>
                      </span>
                    }
                    value={(counts.get(row.status) ?? 0).toLocaleString("vi-VN")}
                  />
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    {row.hint}
                  </Typography.Text>
                </Card>
              </Col>
            ))}
          </Row>

          <Card
            title="Danh sách xe gần nhất"
            size="small"
            extra={
              data && data.units.length >= 50 ? (
                <Tag color="blue">Hiển thị 50 xe mới nhất</Tag>
              ) : null
            }
          >
            <Table<VehicleUnitRow>
              rowKey="id"
              size="small"
              columns={UNIT_COLUMNS(modelName)}
              dataSource={data?.units ?? []}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 720 }}
              locale={{
                emptyText: <TableEmpty title="Đại lý này chưa có xe nào trong hệ thống tồn kho." />,
              }}
            />
          </Card>
        </>
      )}
    </div>
  );
}
