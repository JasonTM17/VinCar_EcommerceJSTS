"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Input, Select, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { AdminAiInsightPanel } from "@/components/admin/AdminAiInsightPanel";
import { DonutChart, GroupedBarChart, KpiCard, RankingBar } from "@/components/admin/AdminStatCharts";
import {
  CHART_COLORS,
  formatPercentVi,
  safePercent,
  toChartNumber,
} from "@/components/admin/AdminStatChartCore";
import { formatCount, formatVnd } from "@/lib/admin-finance-insights";

type LoyaltyTier = "BRONZE" | "SILVER" | "GOLD" | "PLATINUM";

type LoyaltyRow = {
  userId: string;
  name: string;
  maskedEmail: string;
  tier: LoyaltyTier;
  tierLabel: string;
  points: number;
  spendVnd: string;
  orders: number;
  reviews: number;
  referrals: number;
  referralRewardsVnd: string;
};

type TierSummary = {
  tier: LoyaltyTier;
  label: string;
  count: number;
};

type TopReferrer = {
  userId: string;
  name: string;
  maskedEmail: string;
  qualified: number;
  rewarded: number;
  rewardVndTotal: string;
};

type LoyaltyListResponse = {
  data: LoyaltyRow[];
  meta: { page: number; limit: number; total: number; pages: number };
  summary: {
    customers: number;
    totalPoints: number;
    tiers: TierSummary[];
    topReferrers: TopReferrer[];
  };
  truncated?: boolean;
};

const PAGE_SIZE = 10;
const TIER_ORDER: readonly LoyaltyTier[] = ["BRONZE", "SILVER", "GOLD", "PLATINUM"];
const TIER_LABELS_VI: Record<LoyaltyTier, string> = {
  BRONZE: "Đồng",
  SILVER: "Bạc",
  GOLD: "Vàng",
  PLATINUM: "Bạch kim",
};
const TIER_BADGE_STYLE: Record<LoyaltyTier, { color: string; backgroundColor: string; borderColor: string }> = {
  BRONZE: { color: "#e8a87c", backgroundColor: "#e8a87c1a", borderColor: "#e8a87c40" },
  SILVER: { color: "#c0c7d4", backgroundColor: "#c0c7d41a", borderColor: "#c0c7d440" },
  GOLD: { color: "#fbbf24", backgroundColor: "#fbbf241a", borderColor: "#fbbf2440" },
  PLATINUM: { color: "#a2c9ff", backgroundColor: "#a2c9ff1a", borderColor: "#a2c9ff40" },
};
const DEFAULT_TIER_BADGE_STYLE = { color: "#c0c7d4", backgroundColor: "#c0c7d41a", borderColor: "#c0c7d440" };
const TIER_CHART_COLORS: Record<LoyaltyTier, string> = {
  BRONZE: "#e8a87c",
  SILVER: "#c0c7d4",
  GOLD: CHART_COLORS.amber,
  PLATINUM: "#a2c9ff",
};

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

const token = () => localStorage.getItem(STORAGE_KEYS.token);

function tierLabelOf(tier: string, label?: string | null): string {
  const trimmed = (label ?? "").trim();
  if (trimmed) return trimmed;
  return TIER_LABELS_VI[tier as LoyaltyTier] ?? tier;
}

function tierBadgeStyle(tier: string) {
  return TIER_BADGE_STYLE[tier as LoyaltyTier] ?? DEFAULT_TIER_BADGE_STYLE;
}

function TierBadge({ tier, label }: { tier: string; label?: string | null }) {
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
      style={tierBadgeStyle(tier)}
    >
      {tierLabelOf(tier, label)}
    </span>
  );
}

export default function AdminLoyaltyPage() {
  const [data, setData] = useState<LoyaltyListResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [draftQ, setDraftQ] = useState("");
  const [draftTier, setDraftTier] = useState<"" | LoyaltyTier>("");
  const [appliedQ, setAppliedQ] = useState("");
  const [appliedTier, setAppliedTier] = useState<"" | LoyaltyTier>("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (appliedTier) params.set("tier", appliedTier);
      if (appliedQ) params.set("q", appliedQ);
      const result = await apiFetch<LoyaltyListResponse>(`/admin/loyalty?${params.toString()}`, { token: token() });
      if (!result || typeof result !== "object" || !result.meta || !result.summary) {
        throw new Error("Phản hồi danh sách khách hàng thân thiết không hợp lệ.");
      }
      setData({
        data: Array.isArray(result.data) ? result.data : [],
        meta: {
          page: result.meta.page ?? page,
          limit: result.meta.limit ?? PAGE_SIZE,
          total: result.meta.total ?? 0,
          pages: result.meta.pages ?? 0,
        },
        summary: {
          customers: Number(result.summary.customers ?? 0),
          totalPoints: Number(result.summary.totalPoints ?? 0),
          tiers: Array.isArray(result.summary.tiers) ? result.summary.tiers : [],
          topReferrers: Array.isArray(result.summary.topReferrers) ? result.summary.topReferrers : [],
        },
        truncated: Boolean(result.truncated),
      });
    } catch (e) {
      setData(null);
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
      setLoading(false);
    }
  }, [page, appliedQ, appliedTier, reloadKey]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyFilters() {
    setError("");
    setPage(1);
    setAppliedQ(draftQ.trim());
    setAppliedTier(draftTier);
    setReloadKey((key) => key + 1);
  }

  function resetFilters() {
    setError("");
    setDraftQ("");
    setDraftTier("");
    setAppliedQ("");
    setAppliedTier("");
    setPage(1);
    setReloadKey((key) => key + 1);
  }

  const tierOptions = TIER_ORDER.map((tier) => {
    const found = data?.summary.tiers.find((item) => item.tier === tier);
    return { value: tier, label: tierLabelOf(tier, found?.label) };
  });

  const columns: TableProps<LoyaltyRow>["columns"] = [
    {
      title: "Khách hàng",
      dataIndex: "name",
      render: (_: string, row) => (
        <div className="min-w-[180px]">
          <div className="font-semibold">{row.name || "—"}</div>
          <div className="text-xs opacity-70">{row.maskedEmail || "—"}</div>
        </div>
      ),
    },
    {
      title: "Hạng",
      dataIndex: "tier",
      width: 130,
      render: (_: LoyaltyTier, row) => <TierBadge tier={row.tier} label={row.tierLabel} />,
    },
    {
      title: "Điểm",
      dataIndex: "points",
      align: "right",
      width: 100,
      render: (value: number) => <span className="font-semibold tabular-nums">{formatCount(value)}</span>,
    },
    {
      title: "Tổng chi tiêu",
      dataIndex: "spendVnd",
      align: "right",
      width: 150,
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
    {
      title: "Đơn hàng",
      dataIndex: "orders",
      align: "right",
      width: 100,
      render: (value: number) => <span className="tabular-nums">{formatCount(value)}</span>,
    },
    {
      title: "Đánh giá",
      dataIndex: "reviews",
      align: "right",
      width: 100,
      render: (value: number) => <span className="tabular-nums">{formatCount(value)}</span>,
    },
    {
      title: "Giới thiệu",
      dataIndex: "referrals",
      align: "right",
      width: 105,
      render: (value: number) => <span className="tabular-nums">{formatCount(value)}</span>,
    },
    {
      title: "Thưởng giới thiệu",
      dataIndex: "referralRewardsVnd",
      align: "right",
      width: 160,
      render: (value: string) => <span className="tabular-nums">{formatVnd(value)}</span>,
    },
  ];

  const summary = data?.summary;
  const tierCounts = TIER_ORDER.map((tier) => {
    const found = summary?.tiers.find((item) => item.tier === tier);
    return {
      tier,
      label: tierLabelOf(tier, found?.label),
      count: Number(found?.count ?? 0),
    };
  });
  const topReferrers = summary?.topReferrers ?? [];
  const hasFilters = Boolean(appliedQ || appliedTier);
  const customerCount = Number(summary?.customers ?? 0);
  const totalPoints = Number(summary?.totalPoints ?? 0);
  const avgPoints = customerCount > 0 ? Math.round(totalPoints / customerCount) : null;
  const topTier = tierCounts.reduce<typeof tierCounts[number] | null>(
    (best, item) => (best === null || item.count > best.count ? item : best),
    null,
  );
  const topTierShare = safePercent(topTier?.count ?? 0, customerCount, 1);
  const topReferrerRewardTotal = topReferrers.reduce((sum, item) => sum + toChartNumber(item.rewardVndTotal), 0);
  const topReferrerQualified = topReferrers.reduce((sum, item) => sum + Number(item.qualified ?? 0), 0);
  const topReferrerRewarded = topReferrers.reduce((sum, item) => sum + Number(item.rewarded ?? 0), 0);
  const tierDonut = tierCounts.map((item) => ({
    label: item.label,
    value: item.count,
    formatted: `${formatCount(item.count)} khách`,
    color: TIER_CHART_COLORS[item.tier],
  }));
  const tierRanking = tierCounts.map((item) => ({
    label: item.label,
    value: item.count,
    formatted: `${formatCount(item.count)} khách`,
    color: TIER_CHART_COLORS[item.tier],
  }));
  const referrerBuckets = topReferrers.map((item, index) => item.name || item.maskedEmail || `#${index + 1}`);
  const referrerSeries = [
    {
      label: "Đủ điều kiện",
      color: CHART_COLORS.blue,
      values: topReferrers.map((item) => Number(item.qualified ?? 0)),
    },
    {
      label: "Đã thưởng",
      color: CHART_COLORS.green,
      values: topReferrers.map((item) => Number(item.rewarded ?? 0)),
    },
  ];
  const referrerRanking = topReferrers.map((item, index) => ({
    label: item.name || item.maskedEmail || `#${index + 1}`,
    value: Number(item.qualified ?? 0),
    formatted: `${formatCount(item.qualified ?? 0)} đủ ĐK`,
    secondary: `Đã thưởng ${formatCount(item.rewarded ?? 0)} · Tổng thưởng ${formatVnd(item.rewardVndTotal)}`,
    color: CHART_COLORS.blue,
  }));
  const tierFilterLabel = appliedTier ? tierLabelOf(appliedTier) : "Tất cả hạng";
  const aiContext = `Bộ lọc: ${tierFilterLabel}${appliedQ ? ` · Từ khóa: ${appliedQ}` : ""}${
    summary ? ` · ${formatCount(summary.customers)} khách` : ""
  }`;
  const aiContextNote =
    "Tín hiệu AI tổng hợp theo cửa sổ 30 ngày gần nhất; bộ lọc/trang hiện tại chỉ là ngữ cảnh cho câu hỏi.";
  const aiPrompts = [
    "Hạng thành viên nào đang chiếm tỷ trọng lớn nhất và vì sao?",
    "Điểm thưởng nên được dùng để thúc đẩy hành vi mua nào?",
    "Khách hàng sắp lên hạng nào nên được chăm sóc trước?",
    "Chương trình thưởng giới thiệu đang tạo giá trị ra sao?",
    "Tỷ lệ giữ chân khách hàng thân thiết thay đổi thế nào?",
    "Nhóm khách hàng nào có nguy cơ rời bỏ cần giữ chân?",
  ];

  return (
    <div className="space-y-4">
      <Typography.Title level={2} style={{ marginTop: 0, marginBottom: 0 }}>
        Khách hàng thân thiết
      </Typography.Title>

      <AdminAiInsightPanel
        role="ADMIN"
        title="Phân tích bằng AI · Khách hàng thân thiết"
        context={aiContext}
        contextNote={aiContextNote}
        prompts={aiPrompts}
        placeholder="Hỏi về hạng thành viên, điểm thưởng, giữ chân hoặc giới thiệu…"
      />

      {error && (
        <Alert
          type="error"
          showIcon
          title={error}
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {!loaded ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 2 }, (_, i) => (
              <Card key={i} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Card key={i} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 1 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 8 }} />
        </div>
      ) : data && summary ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Tổng quan khách hàng thân thiết">
            <KpiCard title="Khách hàng thân thiết" value={formatCount(summary.customers)} />
            <KpiCard title="Tổng điểm thưởng" value={formatCount(summary.totalPoints)} />
            <KpiCard
              title="Điểm trung bình mỗi khách"
              value={avgPoints === null ? "—" : formatCount(avgPoints)}
              meta={customerCount > 0 ? `${formatCount(totalPoints)} điểm / ${formatCount(customerCount)} khách` : "Chưa có khách hàng"}
            />
            <KpiCard
              title="Hạng chiếm ưu thế"
              value={topTier && topTier.count > 0 ? topTier.label : "—"}
              meta={topTierShare === null ? "Chưa có dữ liệu hạng" : `${formatCount(topTier?.count ?? 0)} khách · ${formatPercentVi(topTierShare, 1)}`}
            />
            <KpiCard
              title="Thưởng giới thiệu (top)"
              value={topReferrers.length > 0 ? formatVnd(topReferrerRewardTotal) : "—"}
              meta={
                topReferrers.length > 0
                  ? `${formatCount(topReferrerQualified)} đủ ĐK · ${formatCount(topReferrerRewarded)} đã thưởng`
                  : "Chưa có người giới thiệu"
              }
            />
            <KpiCard title="Voucher đổi điểm" value="—" meta="Chưa có API thống kê đổi voucher" />
          </section>

          <Card title="Phân tích hạng thành viên & giới thiệu" size="small">
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Cơ cấu hạng thành viên</h3>
                <DonutChart
                  title="Cơ cấu hạng thành viên"
                  data={tierDonut}
                  centerLabel="Khách hàng"
                  totalFormatted={formatCount(customerCount)}
                  formatValue={(value) => `${formatCount(value)} khách`}
                  emptyTitle="Chưa có dữ liệu hạng thành viên"
                  emptyHint="Hạng sẽ xuất hiện khi khách hàng phát sinh điểm hoặc đơn hàng."
                />
              </div>
              <div>
                <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Xếp hạng hạng thành viên theo số khách</h3>
                <RankingBar
                  title="Xếp hạng hạng thành viên theo số khách"
                  items={tierRanking}
                  formatValue={(value) => `${formatCount(value)} khách`}
                  showShare
                  shareTotal={customerCount}
                  emptyTitle="Chưa có dữ liệu hạng thành viên"
                  emptyHint="Số khách theo từng hạng sẽ xuất hiện tại đây."
                />
              </div>
            </div>
            <div className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">
                So sánh đủ điều kiện và đã thưởng theo người giới thiệu hàng đầu
              </h3>
              <GroupedBarChart
                title="So sánh đủ điều kiện và đã thưởng theo người giới thiệu"
                buckets={referrerBuckets}
                series={referrerSeries}
                formatValue={(value) => formatCount(value)}
                emptyTitle="Chưa có dữ liệu người giới thiệu"
                emptyHint="Người giới thiệu có lượt đủ điều kiện sẽ xuất hiện trên biểu đồ."
              />
            </div>
            <div className="mt-5">
              <h3 className="mb-2 text-xs font-semibold text-[#c0c7d4]">Top người giới thiệu theo lượt đủ điều kiện</h3>
              <RankingBar
                title="Top người giới thiệu theo lượt đủ điều kiện"
                items={referrerRanking}
                formatValue={(value) => `${formatCount(value)} đủ ĐK`}
                showShare
                shareTotal={topReferrerQualified}
                emptyTitle="Chưa có người giới thiệu"
                emptyHint="Người giới thiệu đủ điều kiện sẽ xuất hiện tại đây."
              />
            </div>
          </Card>

          <section aria-label="Phân bố hạng thành viên" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {tierCounts.map((item) => (
              <Card key={item.tier} size="small" styles={{ body: { padding: 16 } }}>
                <div className="flex items-center justify-between gap-3">
                  <TierBadge tier={item.tier} label={item.label} />
                  <span className="text-xl font-bold tabular-nums" style={{ color: "#d4e4fa" }}>
                    {formatCount(item.count)}
                  </span>
                </div>
              </Card>
            ))}
          </section>

          {data.truncated && (
            <Alert
              type="warning"
              showIcon
              title="Danh sách đã được rút gọn theo giới hạn truy vấn; hãy lọc theo hạng hoặc tìm kiếm để xem đầy đủ hơn."
            />
          )}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Card
              title="Danh sách khách hàng"
              extra={
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {formatCount(data.meta.total)} khách hàng
                </Typography.Text>
              }
              styles={{ body: { paddingTop: 14 } }}
            >
              <Space wrap size="small" style={{ marginBottom: 12 }}>
                <Input
                  aria-label="Tìm khách hàng theo tên hoặc email"
                  placeholder="Tên hoặc email khách hàng..."
                  allowClear
                  prefix={<SearchOutlined />}
                  value={draftQ}
                  onChange={(event) => setDraftQ(event.target.value)}
                  onPressEnter={applyFilters}
                  className={`min-h-11 ${FOCUS_RING}`}
                  style={{ width: 260 }}
                />
                <Select
                  aria-label="Lọc theo hạng thành viên"
                  placeholder="Tất cả hạng"
                  allowClear
                  value={draftTier || undefined}
                  onChange={(value) => setDraftTier((value as LoyaltyTier | undefined) ?? "")}
                  options={tierOptions}
                  className={`min-h-11 ${FOCUS_RING}`}
                  style={{ width: 170 }}
                />
                <Button
                  type="primary"
                  icon={<SearchOutlined />}
                  onClick={applyFilters}
                  loading={loading && loaded}
                  className={`min-h-11 ${FOCUS_RING}`}
                >
                  Lọc
                </Button>
                <Button
                  icon={<ReloadOutlined />}
                  onClick={resetFilters}
                  className={`min-h-11 ${FOCUS_RING}`}
                >
                  Đặt lại
                </Button>
              </Space>

              <Table<LoyaltyRow>
                rowKey="userId"
                size="middle"
                loading={loading && loaded}
                columns={columns}
                dataSource={data.data}
                scroll={{ x: 1120 }}
                pagination={{
                  current: data.meta.page,
                  pageSize: data.meta.limit,
                  total: data.meta.total,
                  showSizeChanger: false,
                  showTotal: (total) => `${total.toLocaleString("vi-VN")} khách hàng`,
                  onChange: (nextPage) => setPage(nextPage),
                }}
                locale={{
                  emptyText: (
                    <TableEmpty
                      title={hasFilters ? "Không có khách hàng phù hợp" : "Chưa có khách hàng thân thiết"}
                      hint={
                        hasFilters
                          ? "Thử nới lỏng bộ lọc hoặc đặt lại để xem toàn bộ khách hàng."
                          : "Khách hàng sẽ xuất hiện tại đây khi phát sinh đơn hàng hoặc hoạt động thành viên."
                      }
                    />
                  ),
                }}
              />
            </Card>

            <Card title="Top người giới thiệu">
              {topReferrers.length === 0 ? (
                <TableEmpty
                  title="Chưa có người giới thiệu"
                  hint="Người giới thiệu đủ điều kiện sẽ xuất hiện tại đây."
                />
              ) : (
                <ol className="space-y-2" aria-label="Danh sách người giới thiệu hàng đầu">
                  {topReferrers.map((item, index) => (
                    <li
                      key={item.userId || `${item.maskedEmail}-${index}`}
                      className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold tabular-nums text-[#8a919e]">#{index + 1}</span>
                          <span className="truncate text-sm font-semibold text-[#d4e4fa]">{item.name || "—"}</span>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[#8a919e]">{item.maskedEmail || "—"}</div>
                        <div className="mt-1 text-xs text-[#c0c7d4]">
                          Đủ điều kiện {formatCount(item.qualified)} · Đã thưởng {formatCount(item.rewarded)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-[#8a919e]">Tổng thưởng</div>
                        <div className="text-sm font-bold tabular-nums text-[#d4e4fa]">
                          {formatVnd(item.rewardVndTotal)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>
        </>
      ) : (
        <Card>
          <TableEmpty
            title="Không tải được dữ liệu khách hàng thân thiết"
            hint="Nhấn “Thử lại” ở thông báo lỗi phía trên."
          />
        </Card>
      )}
    </div>
  );
}
