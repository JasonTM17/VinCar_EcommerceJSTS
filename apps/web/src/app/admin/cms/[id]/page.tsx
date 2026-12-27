"use client";

import { use, useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, Descriptions, Form, Input, Popconfirm, Skeleton, Space, Typography } from "antd";
import { ArrowLeftOutlined, CloudUploadOutlined, EyeOutlined, HistoryOutlined, SaveOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import type { AdminCmsPageDetail, CmsBlock } from "@/lib/cms";
import { serpPreview } from "@/lib/seo-audit";
import { CmsBlocksEditor } from "@/components/admin/cms/CmsBlocksEditor";
import { AdminLegacyDarkSurface } from "@/components/admin/AdminLegacyDarkSurface";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";

function token() {
  return localStorage.getItem(STORAGE_KEYS.token);
}

export default function AdminCmsEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { message } = App.useApp();
  const [page, setPage] = useState<AdminCmsPageDetail | null>(null);
  const [title, setTitle] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [blocks, setBlocks] = useState<CmsBlock[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const detail = await apiFetch<AdminCmsPageDetail>(`/admin/cms/pages/${id}`, { token: token() });
      setPage(detail);
      setTitle(detail.title);
      setSeoTitle(detail.seoTitle ?? "");
      setSeoDescription(detail.seoDescription ?? "");
      setBlocks(detail.blocks);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function action(name: string, path: string, method = "POST", body?: unknown, successText = "Đã lưu thay đổi.") {
    setBusy(name);
    setError("");
    try {
      await apiFetch(path, {
        method,
        token: token(),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      void message.success(successText);
      setNote("");
      await load();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setError(msg);
      void message.error(msg);
    } finally {
      setBusy("");
    }
  }

  /**
   * Publishing must never ship the last saved revision while the screen shows
   * newer unsaved edits: a dirty form is saved first, then published.
   */
  async function publish() {
    if (!page) return;
    const dirty = isDirty();
    setBusy("publish");
    setError("");
    try {
      if (dirty) {
        await apiFetch(`/admin/cms/pages/${id}`, {
          method: "PATCH",
          token: token(),
          body: JSON.stringify({
            title,
            blocks,
            seoTitle: seoTitle || null,
            seoDescription: seoDescription || null,
            note: note || undefined,
            baseVersion: latestVersion ?? undefined,
          }),
        });
      }
      await apiFetch(`/admin/cms/pages/${id}/publish`, { method: "POST", token: token() });
      void message.success(dirty ? "Đã lưu bản nháp và xuất bản trang." : "Đã xuất bản trang.");
      setNote("");
      await load();
    } catch (e) {
      const msg = apiErrorMessageVi(e);
      setError(msg);
      void message.error(msg);
    } finally {
      setBusy("");
    }
  }

  const isDirty = () => {
    if (!page) return false;
    return (
      title !== page.title ||
      seoTitle !== (page.seoTitle ?? "") ||
      seoDescription !== (page.seoDescription ?? "") ||
      JSON.stringify(blocks) !== JSON.stringify(page.blocks)
    );
  };

  if (!page) {
    return error ? (
      <Alert type="error" showIcon title={error} />
    ) : (
      <Card>
        <Skeleton active title={{ width: "35%" }} paragraph={{ rows: 8 }} />
      </Card>
    );
  }

  const heroBlock = blocks.find((block) => block.type === "hero");
  const richTextBlock = blocks.find((block) => block.type === "rich-text");
  const fallbackDescription =
    (heroBlock && heroBlock.type === "hero" ? heroBlock.description : "") ||
    (richTextBlock && richTextBlock.type === "rich-text" ? richTextBlock.text.slice(0, 160) : "") ||
    "Thêm mô tả SEO để kiểm soát nội dung hiển thị trên Google.";
  const serp = serpPreview({ title: seoTitle || title, description: seoDescription || fallbackDescription });
  const dirty = isDirty();
  const latestVersion = page.revisions[0]?.version ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Space wrap>
          <Button icon={<ArrowLeftOutlined />} href="/admin/cms">Danh sách CMS</Button>
          <Typography.Title level={2} style={{ margin: 0 }}>
            {page.title}
          </Typography.Title>
          <StatusDotChip status={page.status} />
        </Space>
        {page.status === "PUBLISHED" && (
          <Button icon={<EyeOutlined />} href={`/cms/${page.slug}`} target="_blank" rel="noopener noreferrer">
            Xem trang công khai
          </Button>
        )}
      </div>

      {error && <Alert type="error" showIcon title={error} />}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card title="Thông tin chung & SEO" extra={<span className="font-mono text-xs text-[#8a919e]">/cms/{page.slug}</span>}>
            <Form layout="vertical">
              <Form.Item label="Tiêu đề trang">
                <Input aria-label="Tiêu đề trang CMS" value={title} onChange={(e) => setTitle(e.target.value)} />
              </Form.Item>
              <div className="grid gap-x-4 md:grid-cols-2">
                <Form.Item
                  label="Tiêu đề SEO"
                  extra={`${serp.titleLength}/60 ký tự — để trống sẽ dùng tiêu đề trang`}
                >
                  <Input
                    aria-label="Tiêu đề SEO"
                    maxLength={160}
                    value={seoTitle}
                    onChange={(e) => setSeoTitle(e.target.value)}
                    placeholder="Tiêu đề hiển thị trên công cụ tìm kiếm"
                  />
                </Form.Item>
                <Form.Item
                  label="Mô tả SEO"
                  extra={`${serp.descriptionLength}/160 ký tự (khuyến nghị 50–160)`}
                >
                  <Input
                    aria-label="Mô tả SEO"
                    maxLength={320}
                    value={seoDescription}
                    onChange={(e) => setSeoDescription(e.target.value)}
                    placeholder="Mô tả ngắn cho công cụ tìm kiếm"
                  />
                </Form.Item>
              </div>
              <div className="mb-4 rounded-xl border border-white/10 bg-[#010f1f]/45 p-4" aria-label="Xem trước kết quả tìm kiếm">
                <div className="mb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#8a919e]">
                  Xem trước trên Google
                </div>
                <div className="truncate text-[11px] text-[#8a919e]">lacviet-ev.vercel.app › cms › {page.slug}</div>
                <div className="mt-0.5 line-clamp-2 text-[18px] leading-6 text-[#8ab4f8]">{serp.title || "Tiêu đề trang"}</div>
                <div className="mt-1 line-clamp-2 text-xs leading-5 text-[#bdc1c6]">{serp.description}</div>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                  <span className={serp.titleTone === "ok" ? "text-[#34d399]" : "text-[#fbbf24]"}>
                    Tiêu đề {serp.titleLength}/60
                  </span>
                  <span className={serp.descriptionTone === "ok" ? "text-[#34d399]" : "text-[#fbbf24]"}>
                    Mô tả {serp.descriptionLength}/160
                  </span>
                </div>
              </div>
              <Form.Item label="Ghi chú phiên bản" style={{ marginBottom: 0 }}>
                <Input aria-label="Ghi chú phiên bản" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nội dung thay đổi ở lần lưu này" />
              </Form.Item>
            </Form>
          </Card>

          <AdminLegacyDarkSurface>
            <CmsBlocksEditor value={blocks} onChange={setBlocks} />
          </AdminLegacyDarkSurface>
        </div>

        <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Card title="Xuất bản">
            <div className="grid gap-2">
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={busy === "save"}
                disabled={!!busy}
                onClick={() =>
                  void action(
                    "save",
                    `/admin/cms/pages/${id}`,
                    "PATCH",
                    {
                      title,
                      blocks,
                      seoTitle: seoTitle || null,
                      seoDescription: seoDescription || null,
                      note: note || undefined,
                      baseVersion: latestVersion ?? undefined,
                    },
                    "Đã lưu bản nháp mới.",
                  )
                }
              >
                Lưu bản nháp
              </Button>
              <Button
                icon={<CloudUploadOutlined />}
                loading={busy === "publish"}
                disabled={!!busy || page.status === "ARCHIVED"}
                onClick={() => void publish()}
              >
                {dirty ? "Lưu & xuất bản" : "Xuất bản"}
              </Button>
              <Button
                loading={busy === "unpublish"}
                disabled={!!busy || page.status !== "PUBLISHED"}
                onClick={() => void action("unpublish", `/admin/cms/pages/${id}/unpublish`, "POST", undefined, "Đã gỡ xuất bản về bản nháp.")}
              >
                Gỡ xuất bản
              </Button>
              <Popconfirm
                title="Lưu trữ trang này?"
                description="Trang sẽ không còn hiển thị công khai."
                okText="Lưu trữ"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                disabled={!!busy || page.status === "ARCHIVED"}
                onConfirm={() => void action("archive", `/admin/cms/pages/${id}/archive`, "POST", undefined, "Đã lưu trữ trang.")}
              >
                <Button danger loading={busy === "archive"} disabled={!!busy || page.status === "ARCHIVED"}>
                  Lưu trữ
                </Button>
              </Popconfirm>
            </div>

            <Descriptions size="small" column={1} className="mt-4">
              <Descriptions.Item label="Bản đã xuất bản">{page.publishedVersion ? `v${page.publishedVersion}` : "—"}</Descriptions.Item>
              <Descriptions.Item label="Bản nháp">
                {dirty
                  ? "Có thay đổi chưa lưu"
                  : latestVersion
                    ? page.status === "PUBLISHED" && latestVersion > (page.publishedVersion ?? 0)
                      ? `v${latestVersion} chưa xuất bản`
                      : `v${latestVersion}`
                    : "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Xuất bản lúc">
                {page.publishedAt ? new Date(page.publishedAt).toLocaleString("vi-VN") : "—"}
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Card title="Lịch sử phiên bản" extra={<HistoryOutlined className="text-[#8a919e]" />}>
            <div className="space-y-3">
              {page.revisions.map((revision) => (
                <div key={revision.id} className="rounded-xl border border-white/10 bg-[#010f1f]/45 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm">v{revision.version}</strong>
                    <span className="text-[11px] text-[#8a919e]">{new Date(revision.createdAt).toLocaleDateString("vi-VN")}</span>
                  </div>
                  {revision.note && <p className="mt-1 text-xs text-[#c0c7d4]">{revision.note}</p>}
                  <Popconfirm
                    title={`Khôi phục phiên bản v${revision.version}?`}
                    description="Thao tác này tạo một bản nháp mới từ nội dung phiên bản cũ."
                    okText="Khôi phục"
                    cancelText="Hủy"
                    disabled={!!busy}
                    onConfirm={() =>
                      void action(
                        `restore-${revision.id}`,
                        `/admin/cms/pages/${id}/revisions/${revision.id}/restore`,
                        "POST",
                        undefined,
                        `Đã khôi phục từ v${revision.version}.`,
                      )
                    }
                  >
                    <Button size="small" block className="mt-2" loading={busy === `restore-${revision.id}`} disabled={!!busy}>
                      Khôi phục
                    </Button>
                  </Popconfirm>
                </div>
              ))}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
