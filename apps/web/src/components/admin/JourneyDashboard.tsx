"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, Spin, Statistic, Table } from "antd";
import { apiFetch } from "@/lib/api";
import { rate } from "@/lib/journey-dashboard";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";

type Counts = {
  sessions: number;
  views: number;
  starts: number;
  booked: number;
  bookings: number;
  orders: number;
  paid: number;
  cancellations: number;
  refunds: number;
  immature: number;
};
type Row = Counts & { name: string };
type UnlinkedDay = {
  day: string;
  orders: number;
  bookings: number;
  cancellations: number;
  refunds: number;
};
type Unlinked = {
  orders: number;
  bookings: number;
  cancellations: number;
  refunds: number;
  byDay?: UnlinkedDay[];
};
type Report = {
  total: Counts;
  sources: Row[];
  features: Row[];
  sourcesTruncated?: boolean;
  unlinked: Unlinked;
  updatedAt: string;
};

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1";
const time = (date: string) => new Date(date).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

function Funnel({ title, steps }: { title: string; steps: Array<[string, number]> }) {
  return (
    <Card title={title}>
      {steps.map(([label, count], index) => (
        <div className="mb-4 last:mb-0" key={label}>
          <div className="flex justify-between gap-2">
            <span>{label}</span>
            <strong className="tabular-nums">
              {count.toLocaleString("vi-VN")}
              {index > 0 ? " · " + rate(count, steps[index - 1][1]) : ""}
            </strong>
          </div>
          <div className="mt-1 h-2 rounded bg-slate-100" aria-hidden="true">
            <div
              className="h-full rounded bg-blue-600"
              style={{ width: (steps[0][1] ? (100 * count) / steps[0][1] : 0) + "%" }}
            />
          </div>
        </div>
      ))}
    </Card>
  );
}

export function JourneyDashboard() {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<Report>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState({ value: "" });
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    const token = localStorage.getItem(STORAGE_KEYS.token);
    apiFetch<Array<{ key: string; enabled: boolean }>>("/admin/feature-flags", { token })
      .then((rows) => setEnabled(Array.isArray(rows) && rows.some((flag) => flag.key === "funnelDashboard" && flag.enabled)))
      .catch(() => setEnabled(false));
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReport(undefined);
    setFailed(false);
    const path = "/admin/analytics/journey" + (query.value ? "?" + query.value : "");
    apiFetch<Report>(path, {
      token: localStorage.getItem(STORAGE_KEYS.token),
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setReport(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [open, query]);

  if (!enabled) return null;

  function closeOrOpen() {
    if (open) {
      // Closing resets the applied filters so reopening shows the facts the form displays.
      setOpen(false);
      setQuery({ value: "" });
      setFormKey((value) => value + 1);
    } else {
      setOpen(true);
    }
  }

  const totals = report?.total;
  const columns = (nameHeader: string) => [
    { title: nameHeader, dataIndex: "name" },
    { title: "Phiên", dataIndex: "sessions", render: (value: number) => value.toLocaleString("vi-VN") },
    {
      title: "Có lịch",
      render: (_: unknown, row: Row) => row.bookings.toLocaleString("vi-VN") + " · " + rate(row.bookings, row.sessions),
    },
    {
      title: "Có cọc",
      render: (_: unknown, row: Row) => row.paid.toLocaleString("vi-VN") + " · " + rate(row.paid, row.sessions),
    },
  ];

  return (
    <section className="space-y-4">
      <div role="tablist" aria-label="Hành trình mua xe">
        <Button
          role="tab"
          id="journey-tab"
          aria-selected={open}
          aria-controls="journey-panel"
          tabIndex={0}
          type={open ? "default" : "primary"}
          onClick={closeOrOpen}
        >
          Hành trình mua xe
        </Button>
      </div>
      {open && (
        <div role="tabpanel" id="journey-panel" aria-labelledby="journey-tab" className="space-y-4">
          <Card title="Phiên bắt đầu trong kỳ · Giờ Việt Nam">
            <form
              key={formKey}
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                const next = new URLSearchParams();
                new FormData(event.currentTarget).forEach((value, key) => {
                  if (value) next.set(key, String(value));
                });
                setQuery({ value: next.toString() });
              }}
            >
              {(["days", "end", "source", "campaign", "model", "device"] as const).map((key, index) => (
                <label key={key} className="text-xs font-semibold text-slate-600">
                  {["Số ngày", "Đến hết", "Nguồn", "Mã chiến dịch", "Mã mẫu xe", "Thiết bị"][index]}
                  {key === "device" ? (
                    <select name={key} className={`mt-1 block rounded border border-slate-300 p-2 ${FOCUS}`}>
                      <option value="">Tất cả</option>
                      <option value="mobile">Di động</option>
                      <option value="desktop">Máy tính</option>
                    </select>
                  ) : (
                    <input
                      className={`mt-1 block w-40 rounded border border-slate-300 p-2 ${FOCUS}`}
                      type={index === 0 ? "number" : index === 1 ? "date" : "text"}
                      name={key}
                      defaultValue={index === 0 ? 30 : ""}
                      min={index === 0 ? 1 : undefined}
                      max={index === 0 ? 90 : undefined}
                    />
                  )}
                </label>
              ))}
              <Button type="primary" htmlType="submit">
                Cập nhật
              </Button>
            </form>
          </Card>

          {failed ? (
            <Alert type="error" title="Chưa thể tải báo cáo. Kiểm tra bộ lọc và thử lại." />
          ) : !report || !totals ? (
            <div role="status" className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Spin aria-hidden="true" />
              <span>Đang tải báo cáo hành trình…</span>
            </div>
          ) : (
            <>
              {!totals.sessions && <Alert type="info" title="Chưa có phiên đồng ý đo phù hợp." />}
              <div className="grid gap-3 md:grid-cols-4">
                {(
                  [
                    ["Phiên đồng ý đo", totals.sessions],
                    ["Có lịch lái thử", totals.bookings],
                    ["Có đơn", totals.orders],
                    ["Có cọc trong 7 ngày", totals.paid],
                  ] as const
                ).map(([title, count], index) => (
                  <Card key={title}>
                    <Statistic title={title} value={count} />
                    {index > 0 && <p className="mt-1 text-xs text-slate-500">{rate(count, totals.sessions)}</p>}
                  </Card>
                ))}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <Funnel
                  title="Đăng ký lái thử"
                  steps={[
                    ["Bắt đầu", totals.sessions],
                    ["Xem xe", totals.views],
                    ["Mở đăng ký", totals.starts],
                    ["Đã đặt lịch", totals.booked],
                  ]}
                />
                <Funnel
                  title="Mua trực tiếp"
                  steps={[
                    ["Bắt đầu", totals.sessions],
                    ["Tạo đơn", totals.orders],
                    ["Cọc thành công", totals.paid],
                  ]}
                />
              </div>
              <p className="text-xs text-slate-500">
                Mỗi bước tính theo phiên duy nhất, tỷ lệ so với bước trước. Thẻ tổng gồm cả lịch đặt trực tiếp ngoài phễu. Có{" "}
                {totals.immature} phiên có đơn chưa đủ 7 ngày quan sát, {totals.cancellations} phiên có hủy và {totals.refunds} phiên
                có hoàn tiền.
              </p>
              <Card title="Nghiệp vụ không gắn phiên · Toàn hệ thống trong kỳ">
                <p className="text-xs text-slate-600">
                  {report.unlinked.bookings.toLocaleString("vi-VN")} lịch · {report.unlinked.orders.toLocaleString("vi-VN")} đơn ·{" "}
                  {report.unlinked.cancellations.toLocaleString("vi-VN")} hủy · {report.unlinked.refunds.toLocaleString("vi-VN")}{" "}
                  hoàn tiền. Không áp dụng bộ lọc phân nhóm; bảng dưới xếp theo ngày tạo hồ sơ gốc (giờ Việt Nam).
                </p>
                <Table
                  rowKey="day"
                  size="small"
                  className="mt-3"
                  dataSource={report.unlinked.byDay ?? []}
                  columns={[
                    { title: "Ngày", dataIndex: "day" },
                    { title: "Đơn", dataIndex: "orders" },
                    { title: "Lịch", dataIndex: "bookings" },
                    { title: "Hủy", dataIndex: "cancellations" },
                    { title: "Hoàn tiền", dataIndex: "refunds" },
                  ]}
                  pagination={false}
                  locale={{
                    emptyText: <TableEmpty title="Không có nghiệp vụ nào không gắn phiên" />,
                  }}
                />
              </Card>
              {(["sources", "features"] as const).map((kind) => (
                <Card
                  key={kind}
                  title={
                    kind === "sources"
                      ? "Nguồn có nhiều phiên nhất" + (report.sourcesTruncated ? " (tối đa 100)" : "")
                      : "Chuyển đổi sau tương tác · Chỉ thể hiện tương quan"
                  }
                >
                  <Table
                    rowKey="name"
                    scroll={{ x: 550 }}
                    dataSource={report[kind]}
                    columns={columns(kind === "sources" ? "Nguồn" : "Tương tác")}
                    pagination={{ pageSize: 10, hideOnSinglePage: true }}
                    locale={{
                      emptyText: (
                        <TableEmpty
                          title={kind === "sources" ? "Chưa có nguồn nào" : "Chưa có tương tác nào"}
                          hint="Dữ liệu sẽ xuất hiện khi khách đồng ý đo và phát sinh sự kiện."
                        />
                      ),
                    }}
                  />
                </Card>
              ))}
              <p className="text-xs text-slate-500">
                Cập nhật {time(report.updatedAt)} · Phiên không đồng nghĩa với khách hàng duy nhất · Tỷ lệ bắt buộc cần mẫu số lớn
                hơn 0.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
