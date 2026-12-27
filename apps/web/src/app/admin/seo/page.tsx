"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Card, Skeleton, Space, Table, Typography } from "antd";
import type { TableProps } from "antd";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { CockpitKpiCard as KpiCard } from "@/components/admin/cockpit/CockpitKpiCard";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import {
  seoIssueLabel,
  type SeoAuditPageRow,
  type SeoAuditResult,
  type SeoAuditVehicleRow,
  type SeoIssue,
  type SeoIssueSeverity,
} from "@/lib/seo-audit";

const token = () => localStorage.getItem(STORAGE_KEYS.token);

function issueStatus(severity: SeoIssueSeverity): string {
  if (severity === "critical") return "FAILED";
  if (severity === "warning") return "PENDING";
  return "PUBLISHED";
}

function IssueChips({ issues }: { issues: SeoIssue[] }) {
  if (issues.length === 0) return <StatusDotChip status="ACTIVE" label="Đạt" />;
  return (
    <Space size={4} wrap>
      {issues.map((issue) => (
        <StatusDotChip key={issue.code} status={issueStatus(issue.severity)} label={seoIssueLabel(issue.code)} />
      ))}
    </Space>
  );
}

export default function AdminSeoAuditPage() {
  const [audit, setAudit] = useState<SeoAuditResult | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setAudit(await apiFetch<SeoAuditResult>("/admin/seo/audit", { token: token() }));
    } catch (e) {
      setAudit(null);
      setError(apiErrorMessageVi(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const pageColumns: TableProps<SeoAuditPageRow>["columns"] = [
    {
      title: "Trang CMS",
      dataIndex: "title",
      render: (value: string, row) => (
        <div className="min-w-[180px]">
          <div className="font-semibold">{value}</div>
          <a
            href={`/cms/${row.slug}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-xs text-[#8ab4f8] hover:underline"
          >
            /cms/{row.slug}
          </a>
        </div>
      ),
    },
    {
      title: "Điểm",
      dataIndex: "score",
      width: 80,
      align: "right",
      render: (value: number) => <span className="tabular-nums font-semibold">{value}/100</span>,
    },
    {
      title: "Tiêu đề SEO",
      dataIndex: "effectiveTitle",
      render: (value: string, row) => (
        <div className="max-w-[240px]">
          <div className="truncate" title={value}>
            {value}
          </div>
          <div className={`text-xs ${row.seoTitleLength > 60 ? "text-[#ffb4ab]" : "opacity-60"}`}>
            {row.seoTitleLength}/60 ký tự
          </div>
        </div>
      ),
    },
    {
      title: "Mô tả SEO",
      dataIndex: "seoDescriptionLength",
      width: 130,
      align: "right",
      render: (value: number) => (
        <span className={`tabular-nums ${value < 50 || value > 160 ? "text-[#fbbf24]" : ""}`}>{value} ký tự</span>
      ),
    },
    {
      title: "Vấn đề",
      dataIndex: "issues",
      render: (issues: SeoIssue[]) => <IssueChips issues={issues} />,
    },
    {
      title: "Thao tác",
      width: 90,
      render: (_, row) => (
        <Button size="small" href={`/admin/cms/${row.id}`}>
          Sửa
        </Button>
      ),
    },
  ];

  const vehicleColumns: TableProps<SeoAuditVehicleRow>["columns"] = [
    {
      title: "Mẫu xe",
      dataIndex: "name",
      render: (value: string, row) => (
        <div className="min-w-[180px]">
          <div className="font-semibold">{value}</div>
          <a
            href={`/vehicles/${row.slug}`}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-xs text-[#8ab4f8] hover:underline"
          >
            /vehicles/{row.slug}
          </a>
        </div>
      ),
    },
    {
      title: "Điểm",
      dataIndex: "score",
      width: 80,
      align: "right",
      render: (value: number) => <span className="tabular-nums font-semibold">{value}/100</span>,
    },
    {
      title: "Vấn đề",
      dataIndex: "issues",
      render: (issues: SeoIssue[]) => <IssueChips issues={issues} />,
    },
    {
      title: "Thao tác",
      width: 100,
      render: () => (
        <Button size="small" href="/admin/catalog">
          Danh mục
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Typography.Title level={2} style={{ margin: 0 }}>
          SEO &amp; nội dung
        </Typography.Title>
        <Space wrap>
          <Button href="/sitemap.xml" target="_blank" rel="noopener noreferrer">
            Sitemap
          </Button>
          <Button href="/robots.txt" target="_blank" rel="noopener noreferrer">
            Robots
          </Button>
          <Button href="/cms" target="_blank" rel="noopener noreferrer">
            Hub nội dung
          </Button>
        </Space>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          title="Không tải được báo cáo SEO"
          description={error}
          action={
            <Button size="small" onClick={() => void load()}>
              Thử lại
            </Button>
          }
        />
      )}

      {!loaded ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Card key={i} size="small" styles={{ body: { padding: 16 } }}>
                <Skeleton active title={false} paragraph={{ rows: 2 }} />
              </Card>
            ))}
          </div>
          <Skeleton active title={false} paragraph={{ rows: 10 }} />
        </div>
      ) : audit ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <KpiCard title="Điểm SEO tổng" value={`${audit.score}/100`} sparkline="none" />
            <KpiCard
              title="Điểm nội dung CMS"
              value={`${audit.content.score}/100`}
              meta={`${audit.content.publishedPages} trang xuất bản`}
              sparkline="none"
            />
            <KpiCard
              title="Điểm danh mục xe"
              value={`${audit.catalog.score}/100`}
              meta={`${audit.catalog.publishedVehicles} mẫu xe · ${audit.catalog.totalTrims} phiên bản`}
              sparkline="none"
            />
            <KpiCard
              title="Lỗi nghiêm trọng"
              value={audit.issueCounts.critical.toLocaleString("vi-VN")}
              meta="Cần xử lý ngay"
              sparkline="none"
            />
            <KpiCard
              title="Cảnh báo"
              value={audit.issueCounts.warning.toLocaleString("vi-VN")}
              meta="Nên tối ưu sớm"
              sparkline="none"
            />
            <KpiCard
              title="Gợi ý cải thiện"
              value={audit.issueCounts.info.toLocaleString("vi-VN")}
              meta="Tối ưu bổ sung"
              sparkline="none"
            />
          </section>

          <Card
            title="Trang nội dung CMS"
            extra={
              <Typography.Text type="secondary">
                {audit.content.publishedPages} trang · {audit.content.withSeoTitle} có tiêu đề SEO ·{" "}
                {audit.content.withSeoDescription} có mô tả SEO · {audit.content.withSocialImage} có ảnh chia sẻ ·{" "}
                {audit.content.withFaq} có FAQ
              </Typography.Text>
            }
          >
            <Table<SeoAuditPageRow>
              size="middle"
              rowKey="id"
              loading={!loaded}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 1080 }}
              columns={pageColumns}
              dataSource={audit.pages}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có trang CMS xuất bản"
                    hint="Xuất bản trang nội dung để bắt đầu theo dõi chất lượng SEO."
                  />
                ),
              }}
            />
          </Card>

          <Card title="Danh mục xe công khai">
            <Table<SeoAuditVehicleRow>
              size="middle"
              rowKey="id"
              loading={!loaded}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 820 }}
              columns={vehicleColumns}
              dataSource={audit.vehicles}
              locale={{
                emptyText: (
                  <TableEmpty
                    title="Chưa có mẫu xe xuất bản"
                    hint="Xuất bản mẫu xe để kiểm tra ảnh, thông số và phiên bản."
                  />
                ),
              }}
            />
          </Card>

          <Typography.Paragraph type="secondary" style={{ margin: 0, fontSize: 12 }}>
            Báo cáo tính theo quy tắc: tiêu đề SEO ≤ 60 ký tự, mô tả 50–160 ký tự, nội dung tối thiểu 300 ký tự, không
            trùng tiêu đề/mô tả giữa các trang, có ảnh chia sẻ, slug hợp lệ; mẫu xe cần ảnh, thông số và phiên bản có
            giá/tầm di chuyển.
          </Typography.Paragraph>
        </>
      ) : (
        <Card>
          <TableEmpty
            title="Không có dữ liệu SEO"
            hint="Nhấn “Thử lại” ở thông báo lỗi phía trên."
          />
        </Card>
      )}
    </div>
  );
}
