"use client";
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  FileTextOutlined,
  InboxOutlined,
  PercentageOutlined,
  SearchOutlined,
  SwapOutlined,
  TagOutlined,
} from "@ant-design/icons";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import type { TableColumnsType } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { SellerGuard } from "@/app/seller/SellerGuard";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { RoleStatsAiGate } from "@/components/consult/RoleStatsAiGate";
import { DonutChart, HorizontalBarList, KpiCard } from "@/components/charts";
import type { HorizontalBarRow } from "@/components/charts";
import { CHART_PALETTE, formatPctVi, percentOf } from "@/lib/charts";
import { eligibleTradeInCredits } from "@/lib/trade-in-credit";
import {
  DealerScopeGate,
  isSellerScopeBlocked,
  buildSellingPath,
  count,
  formatDateTime,
  sellerToken,
  shortId,
  useSellerDealerScope,
  vnd,
} from "@/app/seller/_shared";

const CONTROL_CLASS = "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]";

/** Row of GET /selling/trade-in-requests (customer + dealer embedded server-side). */
type SellerTradeInRequest = {
  id: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate?: string | null;
  conditionNotes?: string | null;
  /** Prisma Json column; the backend validates http(s) string URLs on create. */
  photos?: unknown;
  status: string;
  offerVnd?: string | null;
  offerNote?: string | null;
  rejectionReason?: string | null;
  appliedOrderId?: string | null;
  appliedAt?: string | null;
  createdAt: string;
  user: { id: string; name: string };
  dealer?: { id: string; name: string; province: string; city: string } | null;
};

type TradeInPatchBody =
  | { action: "START_REVIEW" }
  | { action: "MAKE_OFFER"; offerVnd: string; offerNote?: string }
  | { action: "REJECT"; reason: string };

const MAX_OFFER_VND = 9_223_372_036_854_775_807n;

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "SUBMITTED", label: "Đã gửi" },
  { value: "REVIEWING", label: "Đang thẩm định" },
  { value: "OFFERED", label: "Có báo giá" },
  { value: "ACCEPTED", label: "Đã chấp nhận" },
  { value: "REJECTED", label: "Từ chối" },
  { value: "CANCELLED", label: "Đã hủy" },
];

const TRADE_IN_STATUS_META: Record<string, { label: string; tagColor: string; chartColor: string }> = {
  SUBMITTED: { label: "Đã gửi", tagColor: "gold", chartColor: CHART_PALETTE.amber },
  REVIEWING: { label: "Đang thẩm định", tagColor: "blue", chartColor: CHART_PALETTE.blue },
  OFFERED: { label: "Có báo giá", tagColor: "cyan", chartColor: CHART_PALETTE.cyan },
  ACCEPTED: { label: "Đã chấp nhận", tagColor: "green", chartColor: CHART_PALETTE.emerald },
  REJECTED: { label: "Từ chối", tagColor: "red", chartColor: CHART_PALETTE.rose },
  CANCELLED: { label: "Đã hủy", tagColor: "default", chartColor: CHART_PALETTE.slate },
};

const TRADE_IN_FALLBACK_META = { label: "Đang xử lý", tagColor: "default", chartColor: CHART_PALETTE.slate };

const PIPELINE_ORDER = ["SUBMITTED", "REVIEWING", "OFFERED", "ACCEPTED", "REJECTED", "CANCELLED"];

const PIPELINE_HINTS: Record<string, string> = {
  SUBMITTED: "Khách vừa gửi yêu cầu, chờ tiếp nhận.",
  REVIEWING: "Đại lý đang kiểm tra và thẩm định xe cũ.",
  OFFERED: "Đã gửi báo giá, chờ khách phản hồi.",
  ACCEPTED: "Khách đã đồng ý với báo giá.",
  REJECTED: "Đại lý từ chối tiếp nhận.",
  CANCELLED: "Khách đã hủy yêu cầu.",
};

const TRADE_IN_AI_PROMPTS = [
  "Phễu thu cũ đổi mới đang tắc ở bước nào?",
  "Báo giá nào nên ưu tiên xử lý?",
  "Tín dụng thu cũ đổi mới chưa dùng còn bao nhiêu?",
  "Tỷ lệ chấp nhận báo giá đang thế nào?",
];

function parseVnd(value: string | number | bigint | null | undefined): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return Number.isFinite(value) ? BigInt(Math.trunc(value)) : 0n;
  const raw = String(value ?? "").trim();
  return /^-?\d+$/.test(raw) ? BigInt(raw) : 0n;
}

function tradeInStatusMeta(status: string) {
  return TRADE_IN_STATUS_META[status] ?? TRADE_IN_FALLBACK_META;
}

function photoUrls(row: SellerTradeInRequest): string[] {
  return Array.isArray(row.photos) ? row.photos.filter((url): url is string => typeof url === "string") : [];
}

/** Only http(s) URLs become links; malformed legacy data stays inert text. */
function safeHttpUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

export default function SellerTradeInPage() {
  return (
    <SellerGuard>
      <SellerTradeInContent />
    </SellerGuard>
  );
}

function SellerTradeInContent() {
  const { message } = App.useApp();
  const scope = useSellerDealerScope();
  const scopeDealerId = scope.needsManagerScope ? scope.dealerId : undefined;

  const [status, setStatus] = useState("");
  const [searchText, setSearchText] = useState("");
  const [rows, setRows] = useState<SellerTradeInRequest[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [offerTarget, setOfferTarget] = useState<SellerTradeInRequest | null>(null);
  const [offerVndInput, setOfferVndInput] = useState("");
  const [offerNote, setOfferNote] = useState("");
  const [offerError, setOfferError] = useState("");
  const [rejectTarget, setRejectTarget] = useState<SellerTradeInRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState("");

  const load = useCallback(async () => {
    if (!scope.ready) return;
    setLoading(true);
    setError("");
    try {
      const list = await apiFetch<SellerTradeInRequest[]>(
        buildSellingPath("/selling/trade-in-requests", scopeDealerId, status ? { status } : undefined),
        { token: sellerToken() },
      );
      setRows(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [scope.ready, scopeDealerId, status]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Applies one dealer-scoped staff action. The row is replaced from the
   * server response so the table never invents lifecycle state; conflicts
   * reload the queue because another staff member may have claimed the edge.
   */
  async function patch(row: SellerTradeInRequest, body: TradeInPatchBody): Promise<SellerTradeInRequest | null> {
    setBusyId(row.id);
    try {
      const updated = await apiFetch<SellerTradeInRequest>(
        buildSellingPath(`/selling/trade-in-requests/${row.id}`, scopeDealerId),
        { method: "PATCH", token: sellerToken(), body: JSON.stringify(body) },
      );
      setRows((current) =>
        current
          .map((item) => (item.id === row.id ? updated : item))
          .filter((item) => !status || item.status === status),
      );
      message.success(`Đã cập nhật: ${tradeInStatusMeta(updated.status).label}.`);
      return updated;
    } catch (e) {
      message.error(apiErrorMessageVi(e));
      void load();
      return null;
    } finally {
      setBusyId(null);
    }
  }

  function openOfferModal(row: SellerTradeInRequest) {
    setOfferTarget(row);
    setOfferVndInput("");
    setOfferNote("");
    setOfferError("");
  }

  async function submitOffer() {
    if (!offerTarget || busyId) return;
    const rawAmount = offerVndInput.trim();
    if (!/^\d+$/.test(rawAmount)) {
      setOfferError("Vui lòng nhập giá đề xuất là số nguyên dương tính bằng VND.");
      return;
    }
    if (rawAmount.length > 19) {
      setOfferError("Giá đề xuất vượt giới hạn hệ thống.");
      return;
    }
    const amount = BigInt(rawAmount);
    if (amount < 1n) {
      setOfferError("Vui lòng nhập giá đề xuất là số nguyên dương tính bằng VND.");
      return;
    }
    if (amount > MAX_OFFER_VND) {
      setOfferError("Giá đề xuất vượt giới hạn hệ thống.");
      return;
    }
    const note = offerNote.trim();
    if (note.length > 1000) {
      setOfferError("Ghi chú báo giá tối đa 1.000 ký tự.");
      return;
    }

    setOfferError("");
    const updated = await patch(offerTarget, {
      action: "MAKE_OFFER",
      offerVnd: amount.toString(),
      ...(note ? { offerNote: note } : {}),
    });
    if (updated) {
      setOfferTarget(null);
      setOfferVndInput("");
      setOfferNote("");
    }
  }

  function openRejectModal(row: SellerTradeInRequest) {
    setRejectTarget(row);
    setRejectReason("");
    setRejectError("");
  }

  async function submitReject() {
    if (!rejectTarget || busyId) return;
    const reason = rejectReason.trim();
    if (!reason) {
      setRejectError("Vui lòng nhập lý do từ chối.");
      return;
    }
    if (reason.length > 1000) {
      setRejectError("Lý do từ chối tối đa 1.000 ký tự.");
      return;
    }

    setRejectError("");
    const updated = await patch(rejectTarget, { action: "REJECT", reason });
    if (updated) {
      setRejectTarget(null);
      setRejectReason("");
    }
  }

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (row) =>
        row.id.toLowerCase().includes(q) ||
        row.user?.name?.toLowerCase().includes(q) ||
        row.brand.toLowerCase().includes(q) ||
        row.model.toLowerCase().includes(q) ||
        (row.plate ?? "").toLowerCase().includes(q),
    );
  }, [rows, searchText]);

  const summary = useMemo(() => {
    let submitted = 0;
    let reviewing = 0;
    let offered = 0;
    let accepted = 0;
    let totalOfferVnd = 0n;
    for (const row of rows) {
      if (row.status === "SUBMITTED") submitted += 1;
      if (row.status === "REVIEWING") reviewing += 1;
      if (row.status === "OFFERED") offered += 1;
      if (row.status === "ACCEPTED") accepted += 1;
      const offer = parseVnd(row.offerVnd);
      if (offer > 0n) totalOfferVnd += offer;
    }
    const eligibleCreditVnd = eligibleTradeInCredits(rows).reduce((sum, row) => sum + row.creditVnd, 0n);
    return {
      total: rows.length,
      submitted,
      reviewing,
      offered,
      accepted,
      totalOfferVnd,
      eligibleCreditVnd,
    };
  }, [rows]);

  const statusRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = row.status || "UNKNOWN";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const ordered: Array<{ status: string; label: string; color: string; count: number; hint: string }> = PIPELINE_ORDER.map(
      (key) => {
        const meta = tradeInStatusMeta(key);
        return {
          status: key,
          label: meta.label,
          color: meta.chartColor,
          count: counts.get(key) ?? 0,
          hint: PIPELINE_HINTS[key] ?? "",
        };
      },
    );
    for (const [key, value] of counts.entries()) {
      if (PIPELINE_ORDER.includes(key)) continue;
      const meta = tradeInStatusMeta(key);
      ordered.push({ status: key, label: meta.label, color: meta.chartColor, count: value, hint: "Trạng thái khác" });
    }
    return ordered;
  }, [rows]);

  const statusSlices = statusRows
    .filter((row) => row.count > 0)
    .map((row) => ({ label: row.label, value: row.count, color: row.color }));

  const funnelRows: HorizontalBarRow[] =
    rows.length > 0
      ? statusRows.map((row) => ({
          label: row.label,
          value: row.count,
          display: `${count(row.count)} hồ sơ`,
          color: row.color,
          sharePct: percentOf(row.count, rows.length) ?? 0,
          hint: row.hint,
        }))
      : [];

  const acceptRatePct = percentOf(summary.accepted, summary.total);

  const columns: TableColumnsType<SellerTradeInRequest> = [
    {
      title: "Mã yêu cầu",
      dataIndex: "id",
      key: "id",
      render: (id: string) => <Typography.Text code>{shortId(id)}</Typography.Text>,
    },
    {
      title: "Khách hàng",
      key: "customer",
      render: (_value: unknown, row: SellerTradeInRequest) => (
        <Typography.Text strong>{row.user?.name ?? "—"}</Typography.Text>
      ),
    },
    {
      title: "Xe cũ",
      key: "vehicle",
      render: (_value: unknown, row: SellerTradeInRequest) => (
        <div>
          <Typography.Text strong>
            {row.brand} {row.model}
          </Typography.Text>
          <div className="text-[11px] text-slate-500">
            {row.year} • {row.mileageKm.toLocaleString("vi-VN")} km
          </div>
          {row.plate ? <Typography.Text className="font-mono text-[11px]">{row.plate}</Typography.Text> : null}
        </div>
      ),
    },
    {
      title: "Tình trạng & ảnh",
      key: "condition",
      render: (_value: unknown, row: SellerTradeInRequest) => {
        const urls = photoUrls(row);
        return (
          <div className="max-w-64">
            {row.conditionNotes ? (
              <div className="truncate text-xs" title={row.conditionNotes}>
                {row.conditionNotes}
              </div>
            ) : (
              <Typography.Text type="secondary">—</Typography.Text>
            )}
            {urls.length > 0 ? (
              <Space size={[4, 2]} wrap className="mt-1">
                {urls.slice(0, 3).map((url, index) => {
                  const href = safeHttpUrl(url);
                  return href ? (
                    <Typography.Link key={`${row.id}-photo-${index}`} href={href} target="_blank" rel="noreferrer">
                      Ảnh {index + 1}
                    </Typography.Link>
                  ) : (
                    <Typography.Text key={`${row.id}-photo-${index}`} type="secondary">
                      Ảnh {index + 1}
                    </Typography.Text>
                  );
                })}
                {urls.length > 3 ? <Typography.Text type="secondary">+{urls.length - 3}</Typography.Text> : null}
              </Space>
            ) : null}
          </div>
        );
      },
    },
    {
      title: "Báo giá / lý do",
      key: "offer",
      render: (_value: unknown, row: SellerTradeInRequest) => {
        if (row.offerVnd) {
          return (
            <div>
              <Typography.Text strong>{vnd(row.offerVnd)}</Typography.Text>
              {row.offerNote ? (
                <div className="max-w-52 truncate text-[11px] text-slate-500" title={row.offerNote}>
                  {row.offerNote}
                </div>
              ) : null}
            </div>
          );
        }
        if (row.status === "REJECTED" && row.rejectionReason) {
          return (
            <Typography.Text type="danger" className="block max-w-52 truncate" title={row.rejectionReason}>
              {row.rejectionReason}
            </Typography.Text>
          );
        }
        return <Typography.Text type="secondary">—</Typography.Text>;
      },
    },
    {
      title: "Ngày gửi",
      dataIndex: "createdAt",
      key: "createdAt",
      render: (value: string) => formatDateTime(value),
    },
    {
      title: "Trạng thái",
      dataIndex: "status",
      key: "status",
      render: (value: string) => {
        const meta = tradeInStatusMeta(value);
        return <Tag color={meta.tagColor}>{meta.label}</Tag>;
      },
    },
    {
      title: "Thao tác",
      key: "actions",
      render: (_value: unknown, row: SellerTradeInRequest) => {
        const canStartReview = row.status === "SUBMITTED";
        const canOffer = row.status === "REVIEWING";
        const canReject = row.status === "SUBMITTED" || row.status === "REVIEWING";
        if (!canStartReview && !canOffer && !canReject) return <Typography.Text type="secondary">—</Typography.Text>;
        return (
          <Space size={8} wrap>
            {canStartReview ? (
              <Popconfirm
                title="Bắt đầu thẩm định yêu cầu này?"
                okText="Bắt đầu"
                cancelText="Hủy"
                okButtonProps={{ className: CONTROL_CLASS }}
                cancelButtonProps={{ className: CONTROL_CLASS }}
                onConfirm={() => void patch(row, { action: "START_REVIEW" })}
              >
                <Button type="primary" size="small" loading={busyId === row.id} className={CONTROL_CLASS}>
                  Bắt đầu thẩm định
                </Button>
              </Popconfirm>
            ) : null}
            {canOffer ? (
              <Button
                type="primary"
                size="small"
                loading={busyId === row.id}
                onClick={() => openOfferModal(row)}
                className={CONTROL_CLASS}
              >
                Báo giá
              </Button>
            ) : null}
            {canReject ? (
              <Button
                danger
                size="small"
                loading={busyId === row.id}
                onClick={() => openRejectModal(row)}
                className={CONTROL_CLASS}
              >
                Từ chối
              </Button>
            ) : null}
          </Space>
        );
      },
    },
  ];

  if (isSellerScopeBlocked(scope)) {
    return (
      <div className="space-y-6">
        <DealerScopeGate scope={scope} />
      </div>
    );
  }

  const offerBusy = Boolean(offerTarget && busyId === offerTarget.id);
  const rejectBusy = Boolean(rejectTarget && busyId === rejectTarget.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 4 }}>
            Thu cũ đổi mới
          </Typography.Title>
          <Typography.Text type="secondary">
            Thẩm định và báo giá xe cũ của khách tại phòng trưng bày.
          </Typography.Text>
        </div>
      </div>

      <DealerScopeGate scope={scope} />

      {scope.ready && (
        <RoleStatsAiGate
          endpoint="/consult/seller"
          dealerId={scopeDealerId}
          title="Phân tích AI thu cũ đổi mới"
          detail="Chỉ dùng yêu cầu thu cũ đổi mới của phạm vi đại lý đang xem."
          prompts={TRADE_IN_AI_PROMPTS}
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
        <section aria-label="Chỉ số thu cũ đổi mới" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            <KpiCard key={index} label={`Đang tải chỉ số thu cũ đổi mới ${index + 1}`} value="" loading deltaLabel="" />
          ))}
        </section>
      ) : (
        <>
          <section aria-label="Chỉ số thu cũ đổi mới" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Tổng yêu cầu"
              value={count(summary.total)}
              definition="Hồ sơ thu cũ đổi mới trong danh sách đang tải."
              deltaLabel=""
              tone="primary"
              icon={<InboxOutlined />}
            />
            <KpiCard
              label="Đã gửi"
              value={count(summary.submitted)}
              definition="Chờ đại lý tiếp nhận thẩm định."
              deltaLabel=""
              tone={summary.submitted > 0 ? "warning" : "default"}
              icon={<FileTextOutlined />}
            />
            <KpiCard
              label="Đang thẩm định"
              value={count(summary.reviewing)}
              definition="Đang kiểm tra và thẩm định xe cũ."
              deltaLabel=""
              tone="primary"
              icon={<ClockCircleOutlined />}
            />
            <KpiCard
              label="Có báo giá"
              value={count(summary.offered)}
              definition="Đã gửi báo giá, chờ khách phản hồi."
              deltaLabel=""
              icon={<TagOutlined />}
            />
            <KpiCard
              label="Đã chấp nhận"
              value={count(summary.accepted)}
              definition="Khách đã đồng ý với báo giá."
              deltaLabel=""
              tone="success"
              icon={<CheckCircleOutlined />}
            />
            <KpiCard
              label="Tổng giá trị báo giá"
              value={vnd(summary.totalOfferVnd)}
              definition="Tổng giá trị các báo giá đã đưa ra."
              deltaLabel=""
              tone="warning"
              icon={<DollarOutlined />}
            />
            <KpiCard
              label="Tín dụng khả dụng"
              value={vnd(summary.eligibleCreditVnd)}
              definition="Báo giá đã chấp nhận và chưa dùng cho đơn hàng."
              deltaLabel=""
              tone="success"
              icon={<SwapOutlined />}
            />
            <KpiCard
              label="Tỷ lệ chấp nhận"
              value={formatPctVi(acceptRatePct)}
              definition={`${count(summary.accepted)}/${count(summary.total)} hồ sơ đã chấp nhận báo giá.`}
              deltaLabel=""
              icon={<PercentageOutlined />}
            />
          </section>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={10}>
              <Card
                title="Phân bố trạng thái yêu cầu"
                size="small"
                extra={<Typography.Text type="secondary">Theo bộ lọc hiện tại</Typography.Text>}
              >
                <DonutChart
                  slices={statusSlices}
                  centerValue={count(summary.total)}
                  centerLabel="hồ sơ"
                  valueFormatter={(value) => `${count(value)} hồ sơ`}
                  ariaLabel="Phân bố yêu cầu thu cũ đổi mới theo trạng thái"
                  emptyTitle="Chưa có yêu cầu thu cũ đổi mới nào."
                />
              </Card>
            </Col>
            <Col xs={24} lg={14}>
              <Card
                title="Phễu xử lý hồ sơ"
                size="small"
                extra={<Typography.Text type="secondary">Tất cả trạng thái</Typography.Text>}
              >
                <HorizontalBarList
                  rows={funnelRows}
                  maxValue={rows.length || undefined}
                  valueFormatter={(value) => `${count(value)} hồ sơ`}
                  ariaLabel="Phễu xử lý yêu cầu thu cũ đổi mới theo trạng thái"
                  emptyTitle="Chưa có yêu cầu thu cũ đổi mới nào để hiển thị phễu."
                />
              </Card>
            </Col>
          </Row>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-full overflow-x-auto">
          <Segmented
            className={CONTROL_CLASS}
            options={STATUS_FILTERS}
            value={status}
            onChange={(value) => setStatus(String(value))}
            aria-label="Lọc yêu cầu thu cũ đổi mới theo trạng thái"
          />
        </div>
        <Space>
          <Input.Search
            className={CONTROL_CLASS}
            enterButton={<><span className="sr-only">Tìm kiếm</span><SearchOutlined aria-hidden="true" /></>}
            allowClear
            placeholder="Tìm khách hàng, xe hoặc mã yêu cầu..."
            aria-label="Tìm kiếm yêu cầu thu cũ đổi mới"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{ width: 280 }}
          />
        </Space>
      </div>

      <Card>
        <Table<SellerTradeInRequest>
          rowKey="id"
          columns={columns}
          dataSource={loading ? [] : filteredRows}
          scroll={{ x: 1120 }}
          locale={{
            emptyText: loading ? (
              <div aria-busy="true" aria-label="Đang tải yêu cầu thu cũ đổi mới">
                <Skeleton active title={false} paragraph={{ rows: 6 }} />
              </div>
            ) : error ? (
              <TableEmpty title="Không tải được yêu cầu thu cũ đổi mới." hint="Kiểm tra kết nối và thử lại." />
            ) : rows.length > 0 && filteredRows.length === 0 ? (
              <TableEmpty
                title="Không có yêu cầu phù hợp bộ lọc."
                hint="Thử từ khóa khác hoặc chọn lại trạng thái."
              />
            ) : (
              <TableEmpty
                title="Chưa có yêu cầu thu cũ đổi mới nào."
                hint="Yêu cầu của khách thuộc phòng trưng bày sẽ xuất hiện tại đây."
              />
            ),
          }}
        />
      </Card>

      <Modal
        open={Boolean(offerTarget)}
        title="Báo giá xe cũ"
        okText="Gửi báo giá"
        cancelText="Hủy"
        confirmLoading={offerBusy}
        okButtonProps={{ className: CONTROL_CLASS }}
        cancelButtonProps={{ disabled: offerBusy, className: CONTROL_CLASS }}
        mask={{ closable: !offerBusy }}
        onOk={() => void submitOffer()}
        onCancel={() => {
          if (!offerBusy) setOfferTarget(null);
        }}
      >
        <Form layout="vertical">
          <Form.Item
            label="Giá đề xuất (VND)"
            validateStatus={offerError ? "error" : ""}
            help={offerError || "Nhập số nguyên dương, không dùng dấu phẩy."}
          >
            <InputNumber<string>
              aria-label="Giá đề xuất bằng VND"
              inputMode="numeric"
              stringMode
              controls={false}
              value={offerVndInput}
              onChange={(value) => setOfferVndInput(value ?? "")}
              placeholder="Ví dụ: 150000000"
              maxLength={19}
              className="w-full min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            />
          </Form.Item>
          <Form.Item label="Ghi chú báo giá (không bắt buộc)">
            <Input.TextArea
              aria-label="Ghi chú báo giá"
              rows={3}
              maxLength={1000}
              value={offerNote}
              onChange={(e) => setOfferNote(e.target.value)}
              placeholder="Ví dụ: báo giá sau khi kiểm tra trực tiếp"
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        title="Từ chối yêu cầu thu cũ đổi mới"
        okText="Xác nhận từ chối"
        cancelText="Hủy"
        confirmLoading={rejectBusy}
        okButtonProps={{ className: CONTROL_CLASS }}
        cancelButtonProps={{ disabled: rejectBusy, className: CONTROL_CLASS }}
        mask={{ closable: !rejectBusy }}
        onOk={() => void submitReject()}
        onCancel={() => {
          if (!rejectBusy) setRejectTarget(null);
        }}
      >
        <Form layout="vertical">
          <Form.Item label="Lý do từ chối" validateStatus={rejectError ? "error" : ""} help={rejectError || undefined} required>
            <Input.TextArea
              aria-label="Lý do từ chối"
              rows={3}
              maxLength={1000}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Ví dụ: xe không thuộc diện tiếp nhận"
              className="min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
