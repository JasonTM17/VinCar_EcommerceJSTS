"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Input, Select, Space, Table, Typography } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { formatCount } from "@/lib/admin-finance-insights";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { ChartError, DonutChart, KpiCard, RankingBar, TrendLineChart } from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  bucketLabel,
  chartColor,
  formatPercentVi,
  safePercent,
} from "@/components/admin/AdminStatChartCore";

type AuditLogRow = {
  id: string;
  actorId: string | null;
  action: string;
  resource: string;
  resourceId: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
};

type AuditFacet = { value: string; count: number };

type AuditListResponse = {
  data: AuditLogRow[];
  meta: { page: number; limit: number; total: number; pages: number; hasNext: boolean };
  facets: { actions: AuditFacet[]; resources: AuditFacet[] };
};

type AuditFilters = {
  q: string;
  action: string;
  resource: string;
  from: string;
  to: string;
};

const PAGE_SIZE = 25;
const EMPTY_FILTERS: AuditFilters = { q: "", action: "", resource: "", from: "", to: "" };
const token = () => localStorage.getItem(STORAGE_KEYS.token);
const CONTROL_CLASS =
  "min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b9dff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#051424]";

const ACTION_STATUS_HINTS: Array<[string, string]> = [
  ["CREATED", "COMPLETED"],
  ["STATUS", "PENDING"],
  ["ALLOCATED", "ALLOCATED"],
];

const ACTION_LABELS: Record<string, string> = {
  ASSISTANT_CONSULT: "Tư vấn bằng trợ lý AI",
  BANNER_CREATED: "Tạo biểu ngữ",
  BANNER_STATUS: "Đổi trạng thái biểu ngữ",
  BANNER_UPDATED: "Cập nhật biểu ngữ",
  CAMPAIGN_CREATED: "Tạo chiến dịch",
  CAMPAIGN_SPEND_RECORDED: "Ghi nhận chi phí chiến dịch",
  CAMPAIGN_STATUS: "Đổi trạng thái chiến dịch",
  CATALOG_COLOR_CREATED: "Tạo màu xe",
  CATALOG_MODEL_CREATED: "Tạo mẫu xe",
  CATALOG_MODEL_UPDATED: "Cập nhật mẫu xe",
  CATALOG_OPTION_CREATED: "Tạo phụ kiện",
  CATALOG_TRIM_CREATED: "Tạo phiên bản xe",
  CMS_DRAFT_SAVED: "Lưu nháp CMS",
  CMS_PAGE_ARCHIVED: "Lưu trữ trang CMS",
  CMS_PAGE_CREATED: "Tạo trang CMS",
  CMS_PAGE_PUBLISHED: "Xuất bản trang CMS",
  CMS_PAGE_UNPUBLISHED: "Gỡ xuất bản trang CMS",
  CMS_REVISION_RESTORED: "Khôi phục phiên bản CMS",
  COMMISSION_RULE_CREATED: "Tạo quy tắc hoa hồng",
  COMMISSION_RULE_STATUS_UPDATED: "Đổi trạng thái quy tắc hoa hồng",
  COUPON_CREATED: "Tạo mã giảm giá",
  COUPON_STATUS_UPDATED: "Đổi trạng thái mã giảm giá",
  DEALER_CREATED: "Tạo đại lý",
  DEALER_STATUS: "Đổi trạng thái đại lý",
  FEATURE_FLAG_UPDATED: "Cập nhật cờ tính năng",
  LEDGER_ADJUSTED: "Điều chỉnh sổ cái",
  ONROAD_FEE_RULE_CREATED: "Tạo quy tắc phí lăn bánh",
  ONROAD_FEE_RULE_UPDATED: "Cập nhật quy tắc phí lăn bánh",
  ORDER_ALLOCATED: "Phân bổ xe cho đơn",
  ORDER_CANCELLED: "Hủy đơn hàng",
  ORDER_CREATED: "Tạo đơn hàng",
  ORDER_DELIVERED: "Bàn giao xe",
  PAYMENT_SUCCEEDED: "Thanh toán thành công",
  PAYOUT_APPROVED: "Duyệt chi trả",
  PAYOUT_CREATED: "Tạo đợt chi trả",
  PAYOUT_PAID: "Đã chi trả",
  PAYOUT_REJECTED: "Từ chối chi trả",
  PROMOTION_CREATED: "Tạo chương trình khuyến mãi",
  PROMOTION_STATUS_UPDATED: "Đổi trạng thái khuyến mãi",
  PROMOTION_UPDATED: "Cập nhật khuyến mãi",
  REVIEW_CREATED: "Tạo đánh giá xe",
  REVIEW_UPDATED: "Cập nhật đánh giá xe",
  REVIEW_DELETED: "Xóa đánh giá xe",
  REVIEW_HIDDEN: "Ẩn đánh giá xe",
  REVIEW_PUBLISHED: "Xuất bản lại đánh giá xe",
  REFERRAL_CANCELLED: "Hủy lượt giới thiệu",
  REFERRAL_CREATED: "Tạo lượt giới thiệu",
  REFERRAL_QUALIFIED: "Lượt giới thiệu đủ điều kiện",
  REFERRAL_REWARDED: "Xác nhận thưởng giới thiệu",
  REFUND_PROCESSED: "Đã xử lý hoàn tiền",
  REFUND_REJECTED: "Từ chối hoàn tiền",
  REFUND_REQUESTED: "Yêu cầu hoàn tiền",
  SELLER_CREATED: "Tạo người bán",
  SERVICE_BOOKING_COMPLETED: "Hoàn tất bảo dưỡng",
  SERVICE_BOOKING_CONFIRMED: "Xác nhận lịch bảo dưỡng",
  SERVICE_BOOKING_STARTED: "Bắt đầu bảo dưỡng",
  SLOT_CREATED: "Tạo khung giờ lái thử",
  TEST_DRIVE_BOOKED: "Đặt lịch lái thử",
  TEST_DRIVE_COMPLETED: "Hoàn tất lịch lái thử",
  TEST_DRIVE_NO_SHOW: "Ghi nhận khách vắng lịch lái thử",
  UNIT_CREATED: "Nhập xe vào kho",
};

const RESOURCE_LABELS: Record<string, string> = {
  AssistantConsult: "Lượt tư vấn",
  Banner: "Biểu ngữ",
  CmsPage: "Trang CMS",
  CommissionRule: "Quy tắc hoa hồng",
  Coupon: "Mã giảm giá",
  ExteriorColor: "Màu ngoại thất",
  FeatureFlag: "Cờ tính năng",
  LedgerEntry: "Bút toán sổ cái",
  MarketingCampaign: "Chiến dịch tiếp thị",
  OnRoadFeeRule: "Quy tắc phí lăn bánh",
  Order: "Đơn hàng",
  Payment: "Thanh toán",
  Payout: "Đợt chi trả",
  Promotion: "Khuyến mãi",
  Refund: "Hoàn tiền",
  ServiceAppointment: "Lịch bảo dưỡng",
  TestDrive: "Lịch lái thử",
  TestDriveSlot: "Khung giờ lái thử",
  TrimOption: "Phụ kiện",
  User: "Người dùng",
  VehicleModel: "Mẫu xe",
  VehicleReview: "Đánh giá xe",
  VehicleTrim: "Phiên bản xe",
  VehicleUnit: "Xe trong kho",
  dealer: "Đại lý",
};

function actionStatusTone(action: string): string {
  for (const [key, status] of ACTION_STATUS_HINTS) {
    if (action.includes(key)) return status;
  }
  return "";
}

const actionLabel = (action: string) => ACTION_LABELS[action] ?? action;
const resourceLabel = (resource: string) => RESOURCE_LABELS[resource] ?? resource;

function filterParams(filters: AuditFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.action) params.set("action", filters.action);
  if (filters.resource) params.set("resource", filters.resource);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  return params;
}

function formatMetaValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value.length > 40 ? `${value.slice(0, 40)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    const text = JSON.stringify(value);
    if (!text) return "—";
    return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  } catch {
    return "[không hiển thị được]";
  }
}

function formatMetaJson(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "[không hiển thị được]";
  }
}

export default function AdminAuditPage() {
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [meta, setMeta] = useState<AuditListResponse["meta"]>({ page: 1, limit: PAGE_SIZE, total: 0, pages: 0, hasNext: false });
  const [facets, setFacets] = useState<AuditListResponse["facets"]>({ actions: [], resources: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<AuditFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_FILTERS);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const params = filterParams(filters);
      params.set("page", String(page));
      params.set("limit", String(PAGE_SIZE));
      const data = await apiFetch<AuditListResponse>(`/admin/audit-logs?${params.toString()}`, { token: token() });
      if (!data || !data.meta) throw new Error("Phản hồi nhật ký không hợp lệ.");
      setRows(Array.isArray(data.data) ? data.data : []);
      setMeta({
        page: data.meta.page ?? page,
        limit: data.meta.limit ?? PAGE_SIZE,
        total: data.meta.total ?? 0,
        pages: data.meta.pages ?? 0,
        hasNext: Boolean(data.meta.hasNext),
      });
      setFacets({
        actions: Array.isArray(data.facets?.actions) ? data.facets.actions : [],
        resources: Array.isArray(data.facets?.resources) ? data.facets.resources : [],
      });
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyFilters() {
    if (draft.from && draft.to && draft.from > draft.to) {
      setError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.");
      return;
    }
    setError("");
    setPage(1);
    setFilters({
      q: draft.q.trim(),
      action: draft.action,
      resource: draft.resource,
      from: draft.from,
      to: draft.to,
    });
  }

  function resetFilters() {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
  }

  const actionOptions = useMemo(() => {
    const options = facets.actions.map((item) => ({
      value: item.value,
      label: `${actionLabel(item.value)} (${item.count})`,
    }));
    if (draft.action && !options.some((option) => option.value === draft.action)) {
      options.unshift({ value: draft.action, label: actionLabel(draft.action) });
    }
    return options;
  }, [facets.actions, draft.action]);

  const resourceOptions = useMemo(() => {
    const options = facets.resources.map((item) => ({
      value: item.value,
      label: `${resourceLabel(item.value)} (${item.count})`,
    }));
    if (draft.resource && !options.some((option) => option.value === draft.resource)) {
      options.unshift({ value: draft.resource, label: resourceLabel(draft.resource) });
    }
    return options;
  }, [facets.resources, draft.resource]);

  const csvPath = useMemo(() => {
    const params = filterParams(filters).toString();
    return params ? `/admin/audit-logs/export.csv?${params}` : "/admin/audit-logs/export.csv";
  }, [filters]);

  const activeFilterLabels = [
    filters.q ? `từ khóa "${filters.q}"` : "",
    filters.action ? `hành động ${actionLabel(filters.action)}` : "",
    filters.resource ? `đối tượng ${resourceLabel(filters.resource)}` : "",
    filters.from ? `từ ${filters.from}` : "",
    filters.to ? `đến ${filters.to}` : "",
  ].filter(Boolean);
  const hasActiveFilters = activeFilterLabels.length > 0;
  const activeFilterSummary = hasActiveFilters ? activeFilterLabels.join(" · ") : "Không có bộ lọc";

  const rowsWithMeta = rows.filter((row) => row.meta !== null && row.meta !== undefined).length;
  const pageLabel = meta.pages > 0 ? `${formatCount(meta.page)}/${formatCount(meta.pages)}` : formatCount(meta.page);

  const actionCounts = new Map<string, number>();
  const dayCounts = new Map<string, number>();
  for (const row of rows) {
    actionCounts.set(row.action, (actionCounts.get(row.action) ?? 0) + 1);
    const dateKey = typeof row.createdAt === "string" ? row.createdAt.slice(0, 10) : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      dayCounts.set(dateKey, (dayCounts.get(dateKey) ?? 0) + 1);
    }
  }
  const sortedActions = [...actionCounts.entries()].sort(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0]),
  );
  const topActions = sortedActions.slice(0, 5);
  const remainingActionCount = sortedActions.slice(5).reduce((sum, [, count]) => sum + count, 0);
  const pageActionDonut = [
    ...topActions.map(([action, count], index) => ({
      label: actionLabel(action),
      value: count,
      color: chartColor(index),
      formatted: `${formatCount(count)} sự kiện`,
    })),
    ...(remainingActionCount > 0
      ? [
          {
            label: "Hành động khác",
            value: remainingActionCount,
            color: CHART_COLORS.slate,
            formatted: `${formatCount(remainingActionCount)} sự kiện`,
          },
        ]
      : []),
  ].filter((entry) => entry.value > 0);

  const dayBuckets = [...dayCounts.keys()].sort();
  const dayValues = dayBuckets.map((key) => dayCounts.get(key) ?? 0);
  const facetActionRanking = [...facets.actions]
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value))
    .slice(0, 8)
    .map((item) => ({
      label: actionLabel(item.value),
      value: item.count,
      formatted: `${formatCount(item.count)} sự kiện`,
    }));
  const facetResourceRanking = [...facets.resources]
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value))
    .slice(0, 8)
    .map((item) => ({
      label: resourceLabel(item.value),
      value: item.count,
      formatted: `${formatCount(item.count)} sự kiện`,
    }));
  const chartsFailed = Boolean(error) && rows.length === 0 && !loading;

  const aiContext = `Bộ lọc nhật ký: ${activeFilterSummary} · ${formatCount(meta.total)} sự kiện phù hợp`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc nhật ký hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Có hoạt động quản trị nào bất thường trong nhật ký gần đây?",
    "Hành động nào nên được kiểm tra lại để đảm bảo an toàn?",
    "Ai đang thực hiện nhiều thao tác nhạy cảm nhất?",
    "Có dấu hiệu lạm dụng quyền quản trị nào không?",
    "Nhóm đối tượng nào bị thay đổi nhiều nhất?",
    "Xuất CSV nhật ký có rủi ro lộ dữ liệu gì cần lưu ý?",
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Typography.Title level={2} style={{ margin: 0 }}>
            Nhật ký quản trị
          </Typography.Title>
          <Typography.Text type="secondary" className="text-xs">
            Tra cứu hoạt động quản trị theo hành động, đối tượng, actor và khoảng ngày UTC.
          </Typography.Text>
        </div>
        <Space size={8} wrap>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            CSV tối đa 5.000 dòng theo bộ lọc
          </Typography.Text>
          <CsvDownloadButton path={csvPath} label="Tải CSV" />
        </Space>
      </div>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Nhật ký quản trị"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về hoạt động bất thường, thao tác nhạy cảm hoặc rủi ro xuất dữ liệu…"
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tóm tắt nhật ký quản trị">
        <KpiCard
          title="Sự kiện phù hợp"
          value={formatCount(meta.total)}
          loading={loading && rows.length === 0}
          meta={`${formatCount(facets.actions.length)} hành động · ${formatCount(facets.resources.length)} đối tượng`}
        />
        <KpiCard
          title="Trang hiện tại"
          value={formatCount(rows.length)}
          loading={loading && rows.length === 0}
          meta={`Trang ${pageLabel} · ${formatCount(meta.limit)} dòng/trang`}
        />
        <KpiCard
          title="Có chi tiết trong trang"
          value={formatCount(rowsWithMeta)}
          loading={loading && rows.length === 0}
          meta={
            rows.length > 0
              ? `${formatPercentVi(safePercent(rowsWithMeta, rows.length, 1))} sự kiện trên trang`
              : "Chưa có sự kiện trên trang"
          }
        />
        <KpiCard
          title="Hành động / đối tượng"
          value={`${formatCount(facets.actions.length)} / ${formatCount(facets.resources.length)}`}
          loading={loading && rows.length === 0}
          meta="Giá trị phân biệt theo bộ lọc từ/đến/tìm kiếm"
        />
      </section>

      {chartsFailed ? (
        <ChartError title="Không tải được biểu đồ nhật ký" message={error} onRetry={() => void load()} />
      ) : (
        <section className="grid gap-4 lg:grid-cols-2" aria-label="Biểu đồ nhật ký quản trị">
          <Card title="Cơ cấu hành động trên trang hiện tại" size="small">
            <DonutChart
              title="Cơ cấu hành động trên trang hiện tại"
              ariaLabel="Phân bố hành động quản trị trong các sự kiện đang hiển thị"
              data={pageActionDonut}
              loading={loading}
              centerLabel="Trang này"
              totalFormatted={`${formatCount(rows.length)} sự kiện`}
              formatValue={(value) => `${formatCount(value)} sự kiện`}
              emptyTitle="Chưa có sự kiện trên trang này"
              emptyHint="Biểu đồ chỉ tính trên các sự kiện đang hiển thị ở trang hiện tại."
            />
            <p className="mt-2 text-[11px] text-[#8a919e]">
              Chỉ tính trên {formatCount(rows.length)} sự kiện đang hiển thị ở trang này (tối đa 5 hành động đầu, phần còn
              lại gộp vào “Hành động khác”).
            </p>
          </Card>
          <Card title="Sự kiện theo ngày (trang hiện tại)" size="small">
            <TrendLineChart
              title="Sự kiện theo ngày trên trang hiện tại"
              ariaLabel="Số sự kiện quản trị theo ngày UTC trong trang hiện tại"
              buckets={dayBuckets}
              series={[{ label: "Số sự kiện", color: CHART_COLORS.blue, values: dayValues }]}
              loading={loading}
              formatValue={(value) => `${formatCount(value)} sự kiện`}
              formatAxis={(value) => formatCount(value)}
              formatBucket={bucketLabel}
              height={230}
              area
              emptyTitle="Chưa có sự kiện trên trang này"
              emptyHint="Sự kiện của trang/bộ lọc hiện tại chưa có ngày tạo hợp lệ."
            />
            <p className="mt-2 text-[11px] text-[#8a919e]">
              API chưa cung cấp chuỗi thời gian toàn hệ thống; biểu đồ chỉ tính trên {formatCount(rows.length)} sự kiện
              đang hiển thị ở trang này theo ngày UTC.
            </p>
          </Card>
          <Card title="Hành động phổ biến theo bộ lọc" size="small">
            <RankingBar
              title="Hành động phổ biến theo bộ lọc"
              ariaLabel="Xếp hạng hành động quản trị theo bộ lọc từ khóa và khoảng ngày"
              items={facetActionRanking}
              loading={loading}
              formatValue={(value) => `${formatCount(value)} sự kiện`}
              maxItems={8}
              emptyTitle="Chưa có hành động nào"
              emptyHint="Facets được tính theo từ khóa và khoảng ngày, không phụ thuộc bộ lọc hành động/đối tượng."
            />
            <p className="mt-2 text-[11px] text-[#8a919e]">
              Facets theo từ khóa và khoảng ngày đang áp dụng; không phụ thuộc bộ lọc hành động/đối tượng.
            </p>
          </Card>
          <Card title="Đối tượng phổ biến theo bộ lọc" size="small">
            <RankingBar
              title="Đối tượng phổ biến theo bộ lọc"
              ariaLabel="Xếp hạng đối tượng bị tác động theo bộ lọc từ khóa và khoảng ngày"
              items={facetResourceRanking}
              loading={loading}
              formatValue={(value) => `${formatCount(value)} sự kiện`}
              maxItems={8}
              emptyTitle="Chưa có đối tượng nào"
              emptyHint="Facets được tính theo từ khóa và khoảng ngày, không phụ thuộc bộ lọc hành động/đối tượng."
            />
            <p className="mt-2 text-[11px] text-[#8a919e]">
              Facets theo từ khóa và khoảng ngày đang áp dụng; không phụ thuộc bộ lọc hành động/đối tượng.
            </p>
          </Card>
        </section>
      )}

      <Card
        title="Bộ lọc &amp; danh sách sự kiện"
        styles={{ body: { paddingTop: 14 } }}
      >
        <Space wrap size="small" style={{ marginBottom: 12 }}>
          <Input
            aria-label="Tìm theo hành động, đối tượng hoặc mã"
            placeholder="Tìm hành động, đối tượng, mã, actor..."
            allowClear
            prefix={<SearchOutlined />}
            value={draft.q}
            onChange={(e) => setDraft((prev) => ({ ...prev, q: e.target.value }))}
            onPressEnter={applyFilters}
            className={CONTROL_CLASS}
            style={{ width: 280 }}
          />
          <Select
            aria-label="Lọc theo hành động"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Hành động"
            value={draft.action || undefined}
            onChange={(value) => setDraft((prev) => ({ ...prev, action: value ?? "" }))}
            options={actionOptions}
            className={CONTROL_CLASS}
            style={{ width: 250 }}
          />
          <Select
            aria-label="Lọc theo đối tượng"
            allowClear
            placeholder="Đối tượng"
            value={draft.resource || undefined}
            onChange={(value) => setDraft((prev) => ({ ...prev, resource: value ?? "" }))}
            options={resourceOptions}
            className={CONTROL_CLASS}
            style={{ width: 190 }}
          />
          <Input
            aria-label="Từ ngày"
            type="date"
            value={draft.from}
            onChange={(e) => setDraft((prev) => ({ ...prev, from: e.target.value }))}
            className={CONTROL_CLASS}
            style={{ width: 150 }}
          />
          <Input
            aria-label="Đến ngày"
            type="date"
            value={draft.to}
            onChange={(e) => setDraft((prev) => ({ ...prev, to: e.target.value }))}
            className={CONTROL_CLASS}
            style={{ width: 150 }}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={applyFilters} loading={loading} className={CONTROL_CLASS}>
            Lọc
          </Button>
          <Button icon={<ReloadOutlined />} onClick={resetFilters} className={CONTROL_CLASS}>
            Đặt lại
          </Button>
        </Space>

        <Typography.Paragraph type="secondary" aria-live="polite" style={{ marginTop: 0, marginBottom: 8, fontSize: 12 }}>
          Đang áp dụng: {activeFilterSummary} · {meta.total.toLocaleString("vi-VN")} sự kiện phù hợp ·{" "}
          {facets.actions.length} hành động · {facets.resources.length} đối tượng. CSV dùng bộ lọc đã áp dụng. Ngày lọc
          theo UTC.
        </Typography.Paragraph>
        {meta.total > 5000 ? (
          <Alert
            type="warning"
            showIcon
            title="CSV chỉ xuất tối đa 5.000 sự kiện theo bộ lọc hiện tại; hãy thu hẹp bộ lọc nếu cần đủ dữ liệu."
            style={{ marginBottom: 12 }}
          />
        ) : null}

        {error ? (
          <Alert
            type="error"
            title={error}
            showIcon
            style={{ marginBottom: 16 }}
            action={
              <Button size="small" className={CONTROL_CLASS} onClick={() => void load()}>
                Thử lại
              </Button>
            }
          />
        ) : null}

        <Table<AuditLogRow>
          rowKey="id"
          loading={loading}
          dataSource={rows}
          pagination={{
            current: meta.page,
            pageSize: meta.limit,
            total: meta.total,
            showSizeChanger: false,
            showTotal: (total) => `${total.toLocaleString("vi-VN")} sự kiện`,
            onChange: (nextPage) => setPage(nextPage),
          }}
          scroll={{ x: 1080 }}
          expandable={{
            rowExpandable: (row) => row.meta !== null && row.meta !== undefined,
            expandedRowRender: (row) => (
              <div className="space-y-2 py-1">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#8a919e]">
                  <span>
                    Hành động: <strong className="text-[#d4e4fa]">{actionLabel(row.action)}</strong> ({row.action})
                  </span>
                  <span>
                    Đối tượng: <strong className="text-[#d4e4fa]">{resourceLabel(row.resource)}</strong>
                    {row.resourceId ? ` · Mã ${row.resourceId}` : ""}
                  </span>
                  <span>
                    Người thực hiện: <strong className="text-[#d4e4fa]">{row.actorId ?? "Hệ thống"}</strong>
                  </span>
                </div>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-[#010f1f]/60 p-3 text-xs text-[#c0c7d4]">
                  {row.meta ? formatMetaJson(row.meta) : "—"}
                </pre>
              </div>
            ),
          }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Không có sự kiện nào"
                hint="Thử nới lỏng bộ lọc hoặc đặt lại để xem toàn bộ nhật ký quản trị."
              />
            ),
          }}
          columns={[
            {
              title: "Thời gian",
              dataIndex: "createdAt",
              width: 170,
              render: (value: string) => new Date(value).toLocaleString("vi-VN"),
            },
            {
              title: "Hành động",
              dataIndex: "action",
              width: 240,
              render: (value: string) => (
                <span title={value}>
                  <StatusDotChip status={actionStatusTone(value)} label={actionLabel(value)} />
                </span>
              ),
            },
            {
              title: "Đối tượng",
              dataIndex: "resource",
              width: 160,
              render: (value: string) => resourceLabel(value),
            },
            {
              title: "Mã",
              dataIndex: "resourceId",
              width: 190,
              render: (value: string | null) =>
                value ? (
                  <Typography.Text code copyable={{ text: value }}>
                    {value.slice(0, 12)}.
                  </Typography.Text>
                ) : (
                  "-"
                ),
            },
            {
              title: "Người thực hiện",
              dataIndex: "actorId",
              width: 160,
              render: (value: string | null) =>
                value ? (
                  <Typography.Text code copyable={{ text: value }}>
                    {value.slice(0, 12)}.
                  </Typography.Text>
                ) : (
                  "Hệ thống"
                ),
            },
            {
              title: "Chi tiết",
              dataIndex: "meta",
              render: (value: Record<string, unknown> | null) => {
                if (!value) return "-";
                const keys = Object.keys(value);
                if (keys.length === 0) return <Typography.Text type="secondary">Không có trường chi tiết</Typography.Text>;
                return (
                  <Typography.Text type="secondary" style={{ wordBreak: "break-word", fontSize: 12 }}>
                    {keys
                      .slice(0, 3)
                      .map((key) => `${key}: ${formatMetaValue(value[key])}`)
                      .join(" · ")}
                    {keys.length > 3 ? ` · +${keys.length - 3} trường` : ""}
                  </Typography.Text>
                );
              },
            },
          ]}
        />
      </Card>
    </div>
  );
}
