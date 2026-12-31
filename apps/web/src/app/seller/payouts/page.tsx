"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Col, Row, Skeleton, Table, Typography } from "antd";
import type { TableColumnsType } from "antd";
import {
  BarChartOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  DownloadOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { downloadCsvFile } from "@/lib/csv";
import { CHART_PALETTE, compactVnd, formatPctVi, percentOf } from "@/lib/charts";
import { toVndNumber } from "@/lib/seller-stats";
import { RoleStatsAiGate } from "@/components/consult/RoleStatsAiGate";
import { DonutChart, KpiCard, LineAreaChart } from "@/components/charts";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  type SellerPayout,
  buildSellingPath,
  count,
  formatDate,
  formatDateTime,
  monthLabel,
  sellerToken,
  shortId,
  statusTag,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

const CONTROL_CLASS = "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";

const PAYOUT_STATUS_META: Record<string, { label: string; color: string }> = {
  PAID: { label: "Đã thanh toán", color: CHART_PALETTE.emerald },
  PENDING: { label: "Chờ duyệt", color: CHART_PALETTE.amber },
  APPROVED: { label: "Đã duyệt chờ chi", color: CHART_PALETTE.cyan },
  REJECTED: { label: "Từ chối", color: CHART_PALETTE.rose },
};

const PAYOUT_STATUS_ORDER = ["PAID", "PENDING", "APPROVED", "REJECTED"];

const PAYOUT_AI_PROMPTS = [
  "Tóm tắt tình hình chi trả và các khoản đang chờ duyệt",
  "Kỳ chi trả nào đang chiếm tỷ trọng lớn nhất?",
  "Khoản chờ duyệt và đã duyệt cần ưu tiên đối soát thế nào?",
  "Xu hướng chi trả theo kỳ có gì đáng chú ý?",
];

function parseVnd(value: string | number | bigint | null | undefined): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
  const raw = String(value ?? "").trim();
  return /^-?\d+$/.test(raw) ? BigInt(raw) : 0n;
}

function normalizePayoutStatus(status: unknown): string {
  const raw = typeof status === "string" ? status.trim().toUpperCase() : "";
  return raw || "UNKNOWN";
}

function payoutPeriodKey(payout: SellerPayout): string {
  for (const candidate of [payout.periodStart, payout.createdAt]) {
    if (!candidate) continue;
    const date = new Date(candidate);
    if (!Number.isNaN(date.getTime())) {
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    }
  }
  return "unknown";
}

const PAYOUT_COLUMNS: TableColumnsType<SellerPayout> = [
  {
    title: "Mã chi trả",
    dataIndex: "id",
    key: "id",
    render: (id: string) => <Typography.Text code>{shortId(id)}</Typography.Text>,
  },
  {
    title: "Kỳ thanh toán",
    key: "period",
    render: (_value: unknown, payout: SellerPayout) =>
      `${formatDate(payout.periodStart)} → ${formatDate(payout.periodEnd)}`,
  },
  {
    title: "Số tiền",
    dataIndex: "amountVnd",
    key: "amountVnd",
    align: "right",
    render: (value: string) => <Typography.Text strong>{vnd(value)}</Typography.Text>,
  },
  {
    title: "Trạng thái",
    dataIndex: "status",
    key: "status",
    render: (status: string) => statusTag(status),
  },
  {
    title: "Ghi chú",
    dataIndex: "note",
    key: "note",
    ellipsis: true,
    render: (note?: string | null) => note ?? "—",
  },
  {
    title: "Ngày tạo",
    dataIndex: "createdAt",
    key: "createdAt",
    render: (value: string) => formatDateTime(value),
  },
];

export default function SellerPayoutsPage() {
  return (
    <SellerGuard>
      <SellerPayoutsContent />
    </SellerGuard>
  );
}

function SellerPayoutsContent() {
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [payouts, setPayouts] = useState<SellerPayout[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerPayout[]>(
        buildSellingPath("/selling/payouts", scopeDealerId),
        { token: sellerToken() },
      );
      setPayouts(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const exportCsv = () => {
    downloadCsvFile(
      `lacviet-chi-tra-${scopeDealerId ?? "seller"}.csv`,
      ["Ma_Payout", "Ky_Bat_Dau", "Ky_Ket_Thuc", "So_Tien_VND", "Trang_Thai", "Ghi_Chu", "Ngay_Tao"],
      payouts.map((p) => [p.id, p.periodStart, p.periodEnd, p.amountVnd, p.status, p.note ?? "", p.createdAt]),
    );
  };

  if (isSellerScopeBlocked(scope)) {
    return (
      <div className="space-y-6">
        <DealerScopeGate scope={scope} />
      </div>
    );
  }

  const statusAgg = new Map<string, { count: number; amount: bigint }>();
  for (const payout of payouts) {
    const key = normalizePayoutStatus(payout.status);
    const current = statusAgg.get(key) ?? { count: 0, amount: 0n };
    current.count += 1;
    current.amount += parseVnd(payout.amountVnd);
    statusAgg.set(key, current);
  }
  const statusRows = [...statusAgg.entries()]
    .map(([status, row]) => {
      const meta = PAYOUT_STATUS_META[status];
      return {
        status,
        label: meta?.label ?? (status === "UNKNOWN" ? "Khác" : status),
        color: meta?.color ?? CHART_PALETTE.slate,
        count: row.count,
        amount: row.amount,
      };
    })
    .sort((a, b) => {
      const aIndex = PAYOUT_STATUS_ORDER.indexOf(a.status);
      const bIndex = PAYOUT_STATUS_ORDER.indexOf(b.status);
      return (aIndex === -1 ? PAYOUT_STATUS_ORDER.length : aIndex) - (bIndex === -1 ? PAYOUT_STATUS_ORDER.length : bIndex);
    });

  const statusAmountOf = (status: string): bigint => statusAgg.get(status)?.amount ?? 0n;
  const totalAllVnd = payouts.reduce((sum, p) => sum + parseVnd(p.amountVnd), 0n);
  const totalPaidVnd = statusAmountOf("PAID");
  const totalPendingVnd = statusAmountOf("PENDING");
  const totalApprovedVnd = statusAmountOf("APPROVED");
  const averageVnd = payouts.length > 0 ? totalAllVnd / BigInt(payouts.length) : 0n;
  const paidCount = statusAgg.get("PAID")?.count ?? 0;
  const pendingCount = statusAgg.get("PENDING")?.count ?? 0;
  const approvedCount = statusAgg.get("APPROVED")?.count ?? 0;
  const paidSharePct = percentOf(paidCount, payouts.length);

  const periodAgg = new Map<string, { total: bigint; paid: bigint; open: bigint; count: number }>();
  for (const payout of payouts) {
    const key = payoutPeriodKey(payout);
    const current = periodAgg.get(key) ?? { total: 0n, paid: 0n, open: 0n, count: 0 };
    const amount = parseVnd(payout.amountVnd);
    const status = normalizePayoutStatus(payout.status);
    current.total += amount;
    if (status === "PAID") current.paid += amount;
    if (status === "PENDING" || status === "APPROVED") current.open += amount;
    current.count += 1;
    periodAgg.set(key, current);
  }
  const periodRows = [...periodAgg.entries()].sort(([a], [b]) => {
    if (a === "unknown") return 1;
    if (b === "unknown") return -1;
    return a.localeCompare(b);
  });
  const periodLabels = periodRows.map(([key]) => (key === "unknown" ? "Khác" : monthLabel(key)));
  const periodTotalValues = periodRows.map(([, row]) => toVndNumber(row.total.toString()));
  const periodPaidValues = periodRows.map(([, row]) => toVndNumber(row.paid.toString()));
  const periodOpenValues = periodRows.map(([, row]) => toVndNumber(row.open.toString()));

  const statusSlices = statusRows
    .filter((row) => row.amount > 0n)
    .map((row) => ({
      label: row.label,
      value: toVndNumber(row.amount.toString()),
      color: row.color,
    }));
  const totalAllNumber = toVndNumber(totalAllVnd.toString());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Thanh toán &amp; Đối soát hoa hồng
          </Typography.Title>
          <Typography.Text type="secondary">
            Lịch sử các đợt chi trả hoa hồng từ nền tảng Lạc Việt EV.
          </Typography.Text>
        </div>
        <Button
          icon={<DownloadOutlined />}
          onClick={exportCsv}
          disabled={payouts.length === 0}
          className={CONTROL_CLASS}
        >
          Xuất CSV ({payouts.length})
        </Button>
      </div>

      <DealerScopeGate scope={scope} />

      {scope.ready && (
        <RoleStatsAiGate
          endpoint="/consult/seller"
          dealerId={scopeDealerId}
          title="Phân tích AI chi trả & đối soát"
          detail="Chỉ dùng dữ liệu chi trả của phạm vi đại lý đang xem."
          prompts={PAYOUT_AI_PROMPTS}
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

      {loading ? (
        <div className="space-y-6" aria-busy="true" aria-label="Đang tải thống kê chi trả">
          <section aria-label="Chỉ số chi trả" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <KpiCard key={index} label={`Đang tải chỉ số chi trả ${index + 1}`} value="" loading deltaLabel="" />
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
      ) : error && payouts.length === 0 ? null : (
        <>
          <section aria-label="Chỉ số chi trả" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <KpiCard
              label="Đã thanh toán"
              value={vnd(totalPaidVnd)}
              definition={`${count(paidCount)} đợt trạng thái PAID${paidSharePct === null ? "" : ` · ${formatPctVi(paidSharePct, 1)} tổng đợt`}.`}
              deltaLabel=""
              tone="success"
              icon={<CheckCircleOutlined />}
            />
            <KpiCard
              label="Chờ duyệt"
              value={vnd(totalPendingVnd)}
              definition={`${count(pendingCount)} đợt đang chờ duyệt.`}
              deltaLabel=""
              tone="warning"
              icon={<ClockCircleOutlined />}
            />
            <KpiCard
              label="Đã duyệt chờ chi"
              value={vnd(totalApprovedVnd)}
              definition={`${count(approvedCount)} đợt đã duyệt, chờ giải ngân.`}
              deltaLabel=""
              tone="primary"
              icon={<WalletOutlined />}
            />
            <KpiCard
              label="Tổng chi trả"
              value={vnd(totalAllVnd)}
              definition={`Tất cả ${count(payouts.length)} đợt trong lịch sử.`}
              deltaLabel=""
              icon={<DollarOutlined />}
            />
            <KpiCard
              label="Bình quân mỗi đợt"
              value={vnd(averageVnd)}
              definition="Tổng chi trả / số đợt đã tải."
              deltaLabel=""
              icon={<BarChartOutlined />}
            />
          </section>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={10}>
              <Card
                title="Cơ cấu chi trả theo trạng thái"
                size="small"
                extra={<Typography.Text type="secondary">{count(payouts.length)} đợt</Typography.Text>}
              >
                <DonutChart
                  slices={statusSlices}
                  centerValue={compactVnd(totalAllNumber)}
                  centerLabel="Tổng chi trả"
                  valueFormatter={compactVnd}
                  ariaLabel="Cơ cấu giá trị chi trả theo trạng thái"
                  emptyTitle="Chưa có khoản chi trả nào để hiển thị cơ cấu."
                />
                {statusRows.length > 0 ? (
                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                    {statusRows.map((row) => (
                      <span key={row.status} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2 py-0.5">
                        <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: row.color }} />
                        {row.label}: <strong>{count(row.count)} đợt</strong>
                      </span>
                    ))}
                  </div>
                ) : null}
              </Card>
            </Col>
            <Col xs={24} lg={14}>
              <Card
                title="Xu hướng chi trả theo kỳ"
                size="small"
                extra={<Typography.Text type="secondary">Đơn vị: VND</Typography.Text>}
              >
                <LineAreaChart
                  labels={periodLabels}
                  ariaLabel="Xu hướng tổng chi trả, đã thanh toán và đang chờ xử lý theo kỳ chi trả"
                  height={260}
                  valueFormatter={compactVnd}
                  axisFormatter={compactVnd}
                  series={[
                    { label: "Tổng đề nghị", color: CHART_PALETTE.blue, values: periodTotalValues },
                    { label: "Đã thanh toán", color: CHART_PALETTE.emerald, values: periodPaidValues },
                    { label: "Đang chờ xử lý", color: CHART_PALETTE.amber, values: periodOpenValues },
                  ]}
                  emptyTitle="Chưa có đợt chi trả nào để vẽ xu hướng."
                />
              </Card>
            </Col>
          </Row>
        </>
      )}

      <Card title="Lịch sử chi trả" size="small">
        <Table<SellerPayout>
          rowKey="id"
          columns={PAYOUT_COLUMNS}
          dataSource={loading ? [] : payouts}
          scroll={{ x: 720 }}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải lịch sử thanh toán">
                <Skeleton active title={false} paragraph={{ rows: 5 }} />
              </div>
            ) : error ? (
              <TableEmpty
                title="Không tải được lịch sử thanh toán."
                hint="Kiểm tra kết nối và thử lại."
              />
            ) : (
              <TableEmpty
                title="Chưa có đợt thanh toán nào."
                hint="Các đợt thanh toán từ nền tảng sẽ xuất hiện tại đây khi được tạo."
              />
            ),
          }}
        />
      </Card>
    </div>
  );
}
