"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Input, Select, Space, Table, Typography } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CsvDownloadButton } from "@/components/finance/CsvDownloadButton";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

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

  return (
    <div className="space-y-4">
      <Card
        title="Nhật ký quản trị"
        extra={
          <Space size={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              CSV tối đa 5.000 dòng theo bộ lọc
            </Typography.Text>
            <CsvDownloadButton path={csvPath} label="Tải CSV" />
          </Space>
        }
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
            style={{ width: 250 }}
          />
          <Select
            aria-label="Lọc theo đối tượng"
            allowClear
            placeholder="Đối tượng"
            value={draft.resource || undefined}
            onChange={(value) => setDraft((prev) => ({ ...prev, resource: value ?? "" }))}
            options={resourceOptions}
            style={{ width: 190 }}
          />
          <Input
            aria-label="Từ ngày"
            type="date"
            value={draft.from}
            onChange={(e) => setDraft((prev) => ({ ...prev, from: e.target.value }))}
            style={{ width: 150 }}
          />
          <Input
            aria-label="Đến ngày"
            type="date"
            value={draft.to}
            onChange={(e) => setDraft((prev) => ({ ...prev, to: e.target.value }))}
            style={{ width: 150 }}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={applyFilters} loading={loading}>
            Lọc
          </Button>
          <Button icon={<ReloadOutlined />} onClick={resetFilters}>
            Đặt lại
          </Button>
        </Space>

        <Typography.Paragraph type="secondary" style={{ marginTop: 0, marginBottom: 12, fontSize: 12 }}>
          {meta.total.toLocaleString("vi-VN")} sự kiện phù hợp · {facets.actions.length} hành động · {facets.resources.length} đối tượng.
          Tìm kiếm theo hành động, đối tượng, mã tài nguyên và actor; ngày lọc theo UTC.
        </Typography.Paragraph>

        {error ? (
          <Alert
            type="error"
            title={error}
            showIcon
            style={{ marginBottom: 16 }}
            action={
              <Button size="small" onClick={() => void load()}>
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
              render: (value: Record<string, unknown> | null) =>
                value ? (
                  <Typography.Text type="secondary" style={{ wordBreak: "break-word" }}>
                    {JSON.stringify(value)}
                  </Typography.Text>
                ) : (
                  "-"
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
