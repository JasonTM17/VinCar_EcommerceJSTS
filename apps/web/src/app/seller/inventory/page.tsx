"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Row, Skeleton, Table, Tag, Typography } from "antd";
import type { TableColumnsType } from "antd";
import {
  AppstoreOutlined,
  BarChartOutlined,
  CarOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  DownloadOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { apiFetch, type Vehicle } from "@/lib/api";
import { getDisplayVehicleName } from "@/lib/car-assets";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import { CHART_PALETTE, compactCount, formatPctVi, percentOf } from "@/lib/charts";
import { toVndNumber } from "@/lib/seller-stats";
import { RoleStatsAiGate } from "@/components/consult/RoleStatsAiGate";
import { BarChart, DonutChart, HorizontalBarList, KpiCard } from "@/components/charts";
import type { HorizontalBarRow } from "@/components/charts";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  count,
  formatDate,
  formatDateTime,
  sellerToken,
  shortId,
  statusTag,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

const CONTROL_CLASS = "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";

type VehicleUnitRow = {
  id: string;
  vin: string | null;
  status: string;
  modelId: string;
  /** Optional forward-compatible trim reference; older API rows omit it. */
  trimId?: string | null;
  createdAt: string;
};

type InventoryResponse = {
  byStatus: Array<{ status: string; count: number }>;
  units: VehicleUnitRow[];
};

/** Every status a VehicleUnit can carry, so the summary never bites on a 0. */
const UNIT_STATUSES: Array<{ status: string; label: string; hint: string; color: string }> = [
  { status: "IN_STOCK", label: "Trong kho", hint: "Sẵn sàng giao ngay", color: CHART_PALETTE.emerald },
  { status: "IN_TRANSIT", label: "Đang vận chuyển", hint: "Trên đường về đại lý", color: CHART_PALETTE.cyan },
  { status: "PREORDER", label: "Đặt trước", hint: "Xe theo lô đặt trước", color: CHART_PALETTE.violet },
  { status: "RESERVED", label: "Đã giữ chỗ", hint: "Khách đã cọc, chờ phân bổ", color: CHART_PALETTE.amber },
  { status: "ALLOCATED", label: "Đã phân bổ", hint: "Gắn với một đơn hàng", color: CHART_PALETTE.blue },
  { status: "SOLD", label: "Đã bán", hint: "Hoàn tất bàn giao", color: CHART_PALETTE.slate },
];

const STATUS_LABEL = new Map(UNIT_STATUSES.map((row) => [row.status, row.label]));
const STATUS_COLOR = new Map(UNIT_STATUSES.map((row) => [row.status, row.color]));

const INVENTORY_AI_PROMPTS = [
  "Mẫu xe nào tồn kho cao hoặc thấp cần cân đối?",
  "Tồn kho sẵn giao và đang vận chuyển hiện ra sao?",
  "Giá trị tồn kho tham chiếu có gì đáng lưu ý?",
  "Trạng thái xe nào cần ưu tiên xử lý trước?",
];

function parseVnd(value: string | number | bigint | null | undefined): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
  const raw = String(value ?? "").trim();
  return /^-?\d+$/.test(raw) ? BigInt(raw) : 0n;
}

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
  const trimNameById = new Map<string, string>();
  const priceByModelId = new Map<string, bigint>();
  for (const vehicle of vehicles) {
    const trims = Array.isArray(vehicle.trims) ? vehicle.trims : [];
    for (const trim of trims) {
      if (trim?.id && trim?.name) trimNameById.set(trim.id, trim.name);
    }
    const prices = trims.map((trim) => parseVnd(trim.basePriceVnd)).filter((price) => price > 0n);
    if (prices.length > 0) {
      priceByModelId.set(
        vehicle.id,
        prices.reduce((lowest, price) => (price < lowest ? price : lowest), prices[0]),
      );
    }
  }
  const modelName = (modelId: string) => nameByModelId.get(modelId) ?? shortId(modelId);

  const counts = new Map((data?.byStatus ?? []).map((row) => [row.status, row.count]));
  const totalUnits = (data?.byStatus ?? []).reduce((sum, row) => sum + row.count, 0);
  const sellable = (counts.get("IN_STOCK") ?? 0) + (counts.get("IN_TRANSIT") ?? 0);
  const inStock = counts.get("IN_STOCK") ?? 0;
  const sold = counts.get("SOLD") ?? 0;
  const sellThroughPct = percentOf(sold, totalUnits);

  const loadedUnits = Array.isArray(data?.units) ? data.units : [];
  const loadedCount = loadedUnits.length;
  const hasTrimData = loadedUnits.some((unit) => Boolean(unit.trimId));
  const pricedUnits = loadedUnits.filter((unit) => priceByModelId.has(unit.modelId));
  const pricedCount = pricedUnits.length;
  const estimatedTotalVnd = pricedUnits.reduce(
    (sum, unit) => sum + (priceByModelId.get(unit.modelId) ?? 0n),
    0n,
  );
  const averageUnitVnd = pricedCount > 0 ? estimatedTotalVnd / BigInt(pricedCount) : null;
  const estimatedTotalNumber = toVndNumber(estimatedTotalVnd.toString());

  const statusRows = [
    ...UNIT_STATUSES.map((row) => ({
      status: row.status,
      label: row.label,
      hint: row.hint,
      color: row.color,
      count: counts.get(row.status) ?? 0,
    })),
    ...Array.from(counts.entries())
      .filter(([status, value]) => value > 0 && !STATUS_LABEL.has(status))
      .map(([status, value]) => ({
        status,
        label: status || "Khác",
        hint: "Trạng thái chưa có nhãn tiếng Việt",
        color: CHART_PALETTE.rose,
        count: value,
      })),
  ];
  const activeStatusRows = statusRows.filter((row) => row.count > 0);
  const statusSlices = activeStatusRows.map((row) => ({
    label: row.label,
    value: row.count,
    color: row.color,
  }));

  const stockGroups = new Map<string, { modelId: string; trimId: string | null; count: number; latest: string }>();
  for (const unit of loadedUnits) {
    const trimId = unit.trimId ?? null;
    const key = `${unit.modelId}::${trimId ?? ""}`;
    const existing = stockGroups.get(key) ?? {
      modelId: unit.modelId,
      trimId,
      count: 0,
      latest: unit.createdAt,
    };
    existing.count += 1;
    if (unit.createdAt && unit.createdAt > existing.latest) existing.latest = unit.createdAt;
    stockGroups.set(key, existing);
  }
  const stockLabel = (row: { modelId: string; trimId: string | null }) => {
    const base = modelName(row.modelId);
    const trimName = row.trimId ? trimNameById.get(row.trimId) : null;
    return trimName ? `${base} · ${trimName}` : base;
  };
  const stockRanked = [...stockGroups.values()]
    .map((row) => ({ ...row, label: stockLabel(row) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const stockTopRows: HorizontalBarRow[] = stockRanked.slice(0, 6).map((row) => ({
    label: row.label,
    value: row.count,
    display: `${count(row.count)} xe`,
    color: CHART_PALETTE.blue,
    sharePct: percentOf(row.count, loadedCount),
    hint: `Mới nhất: ${formatDate(row.latest)}`,
  }));
  const stockRest = stockRanked.slice(6);
  if (stockRest.length > 0) {
    const restCount = stockRest.reduce((sum, row) => sum + row.count, 0);
    stockTopRows.push({
      label: "Mẫu / phiên bản khác",
      value: restCount,
      display: `${count(restCount)} xe`,
      color: CHART_PALETTE.slate,
      sharePct: percentOf(restCount, loadedCount),
      hint: `${stockRest.length} nhóm ngoài top 6`,
    });
  }

  const valueGroups = new Map<string, { modelId: string; count: number; value: bigint }>();
  for (const unit of pricedUnits) {
    const price = priceByModelId.get(unit.modelId) ?? 0n;
    const current = valueGroups.get(unit.modelId) ?? { modelId: unit.modelId, count: 0, value: 0n };
    current.count += 1;
    current.value += price;
    valueGroups.set(unit.modelId, current);
  }
  const valueRanked = [...valueGroups.values()].sort((a, b) => {
    if (b.value === a.value) return modelName(a.modelId).localeCompare(modelName(b.modelId));
    return b.value > a.value ? 1 : -1;
  });
  const valueTopRows: HorizontalBarRow[] = valueRanked.slice(0, 6).map((row) => ({
    label: modelName(row.modelId),
    value: toVndNumber(row.value.toString()),
    display: vnd(row.value),
    color: CHART_PALETTE.emerald,
    sharePct: percentOf(toVndNumber(row.value.toString()), estimatedTotalNumber),
    hint: `${count(row.count)} xe tải gần nhất có giá tham chiếu`,
  }));
  const valueRest = valueRanked.slice(6);
  if (valueRest.length > 0) {
    const restValue = valueRest.reduce((sum, row) => sum + row.value, 0n);
    const restUnits = valueRest.reduce((sum, row) => sum + row.count, 0);
    valueTopRows.push({
      label: "Mẫu khác",
      value: toVndNumber(restValue.toString()),
      display: vnd(restValue),
      color: CHART_PALETTE.slate,
      sharePct: percentOf(toVndNumber(restValue.toString()), estimatedTotalNumber),
      hint: `${count(restUnits)} xe thuộc ${valueRest.length} mẫu ngoài top 6`,
    });
  }

  const referenceDefinition =
    pricedCount > 0
      ? `Ước tính ${count(pricedCount)}/${count(loadedCount)} xe tải gần nhất theo giá niêm yết thấp nhất.`
      : vehicleReferenceError
        ? "Chưa tải được giá tham chiếu từ danh mục mẫu xe."
        : "Chưa có xe nào trong danh sách tải gần nhất có giá tham chiếu.";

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
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Tồn kho &amp; VIN theo đại lý
          </Typography.Title>
          <Typography.Text type="secondary">
            {totalUnits.toLocaleString("vi-VN")} xe trong hệ thống · {sellable.toLocaleString("vi-VN")} xe có thể bán
            ngay (trong kho + đang vận chuyển).
          </Typography.Text>
        </div>
        <Button
          icon={<DownloadOutlined />}
          onClick={exportCsv}
          disabled={!data || data.units.length === 0}
          className={CONTROL_CLASS}
        >
          Xuất CSV ({data?.units.length ?? 0})
        </Button>
      </div>

      <DealerScopeGate scope={scope} />

      {scope.ready && (
        <RoleStatsAiGate
          endpoint="/consult/seller"
          dealerId={scopeDealerId}
          title="Phân tích AI tồn kho & VIN"
          detail="Chỉ dùng dữ liệu tồn kho và danh mục mẫu xe của phạm vi đại lý đang xem."
          prompts={INVENTORY_AI_PROMPTS}
        />
      )}

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" className={CONTROL_CLASS} onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}
      {vehicleReferenceError && (
        <Alert
          type="warning"
          showIcon
          title="Không tải được tên mẫu xe tham chiếu."
          description={vehicleReferenceError}
          action={
            <Button size="small" className={CONTROL_CLASS} onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {loading && !data ? (
        <div className="space-y-6" aria-busy="true" aria-label="Đang tải dữ liệu tồn kho">
          <section aria-label="Chỉ số tồn kho" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <KpiCard key={index} label={`Đang tải chỉ số tồn kho ${index + 1}`} value="" loading deltaLabel="" />
            ))}
          </section>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={10}>
              <Card size="small">
                <Skeleton active title={false} paragraph={{ rows: 6 }} />
              </Card>
            </Col>
            <Col xs={24} lg={14}>
              <Card size="small">
                <Skeleton active title={false} paragraph={{ rows: 6 }} />
              </Card>
            </Col>
          </Row>
        </div>
      ) : data ? (
        <>
          <section aria-label="Chỉ số tồn kho" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard
              label="Tổng xe trong hệ thống"
              value={count(totalUnits)}
              definition="Theo tổng hợp trạng thái toàn đại lý."
              deltaLabel=""
              tone="primary"
              icon={<CarOutlined />}
            />
            <KpiCard
              label="Trong kho"
              value={count(inStock)}
              definition="Xe sẵn sàng giao ngay tại đại lý."
              deltaLabel=""
              tone="success"
              icon={<AppstoreOutlined />}
            />
            <KpiCard
              label="Có thể bán ngay"
              value={count(sellable)}
              definition="Trong kho + đang vận chuyển về đại lý."
              deltaLabel=""
              icon={<CheckCircleOutlined />}
            />
            <KpiCard
              label="Đã bán"
              value={count(sold)}
              definition={`Tỷ lệ bán ${formatPctVi(sellThroughPct)} / tổng xe.`}
              deltaLabel=""
              icon={<BarChartOutlined />}
            />
            <KpiCard
              label="Giá trị tham chiếu"
              value={pricedCount > 0 ? vnd(estimatedTotalVnd) : "—"}
              definition={referenceDefinition}
              deltaLabel=""
              tone="warning"
              icon={<DollarOutlined />}
            />
            <KpiCard
              label="Giá trị TB mỗi xe"
              value={averageUnitVnd !== null ? vnd(averageUnitVnd) : "—"}
              definition={
                pricedCount > 0
                  ? `Trung bình trên ${count(pricedCount)} xe có giá tham chiếu.`
                  : "Chưa có xe nào trong danh sách có giá tham chiếu."
              }
              deltaLabel=""
              icon={<WalletOutlined />}
            />
          </section>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={10}>
              <Card
                title="Cơ cấu tồn kho theo trạng thái"
                size="small"
                extra={<Typography.Text type="secondary">{count(totalUnits)} xe</Typography.Text>}
              >
                <DonutChart
                  slices={statusSlices}
                  centerValue={count(totalUnits)}
                  centerLabel="xe"
                  valueFormatter={(value) => `${count(value)} xe`}
                  ariaLabel="Cơ cấu tồn kho theo trạng thái"
                  emptyTitle="Chưa có xe trong hệ thống tồn kho."
                />
              </Card>
            </Col>
            <Col xs={24} lg={14}>
              <Card
                title="Phân bố số lượng theo trạng thái"
                size="small"
                extra={<Typography.Text type="secondary">Đơn vị: xe</Typography.Text>}
              >
                <BarChart
                  categories={activeStatusRows.map((row) => row.label)}
                  height={240}
                  valueFormatter={(value) => `${count(value)} xe`}
                  axisFormatter={compactCount}
                  ariaLabel="Phân bố số lượng xe tồn kho theo trạng thái"
                  emptyTitle="Chưa có xe trong hệ thống tồn kho."
                  series={[
                    {
                      label: "Số xe",
                      color: CHART_PALETTE.blue,
                      values: activeStatusRows.map((row) => row.count),
                    },
                  ]}
                />
              </Card>
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <Card
                title="Xếp hạng tồn kho theo mẫu / phiên bản"
                size="small"
                extra={<Typography.Text type="secondary">{count(loadedCount)} xe tải gần nhất</Typography.Text>}
              >
                <HorizontalBarList
                  rows={stockTopRows}
                  maxValue={loadedCount || undefined}
                  valueFormatter={(value) => `${count(value)} xe`}
                  ariaLabel="Xếp hạng tồn kho theo mẫu xe và phiên bản trong danh sách tải gần nhất"
                  emptyTitle="Chưa có xe nào trong danh sách tải gần nhất."
                  emptyHint="Danh sách 50 xe mới nhất sẽ xuất hiện khi đại lý có tồn kho."
                />
                {loadedCount > 0 && !hasTrimData ? (
                  <Typography.Text type="secondary" className="mt-3 block text-xs">
                    Dữ liệu tồn kho hiện chưa trả mã phiên bản; xếp hạng theo mẫu xe.
                  </Typography.Text>
                ) : null}
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card
                title="Giá trị tham chiếu theo mẫu"
                size="small"
                extra={<Typography.Text type="secondary">Theo 50 xe tải gần nhất</Typography.Text>}
              >
                <HorizontalBarList
                  rows={valueTopRows}
                  maxValue={estimatedTotalNumber || undefined}
                  valueFormatter={(value) => `${value.toLocaleString("vi-VN")} ₫`}
                  ariaLabel="Giá trị tồn kho tham chiếu theo mẫu xe trong danh sách tải gần nhất"
                  emptyTitle="Chưa có giá trị tham chiếu để hiển thị."
                  emptyHint="Giá trị được ước tính theo giá niêm yết thấp nhất của mẫu xe trong danh mục."
                />
                {pricedCount > 0 ? (
                  <Typography.Text type="secondary" className="mt-3 block text-xs">
                    Ước tính theo giá niêm yết thấp nhất cho {count(pricedCount)}/{count(loadedCount)} xe tải gần nhất;
                    không phải giá trị sổ sách.
                  </Typography.Text>
                ) : null}
              </Card>
            </Col>
          </Row>
        </>
      ) : null}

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
          dataSource={loading ? [] : data?.units ?? []}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 720 }}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải danh sách xe tồn kho">
                <Skeleton active title={false} paragraph={{ rows: 5 }} />
              </div>
            ) : error ? (
              <TableEmpty title="Không tải được danh sách tồn kho." hint="Kiểm tra kết nối và thử lại." />
            ) : (
              <TableEmpty title="Đại lý này chưa có xe nào trong hệ thống tồn kho." />
            ),
          }}
        />
      </Card>
    </div>
  );
}
