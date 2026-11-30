"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, App, Button, Card, DatePicker, Form, Input, Modal, Popconfirm, Select, Space, Table, Typography } from "antd";
import type { DatePickerProps, TableProps } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { apiFetch } from "@/lib/api";
import { StatusTag } from "@/components/admin/antd/StatusTag";
import { TableEmpty } from "@/components/admin/antd/TableEmpty";
import { KpiCard } from "@/components/admin/antd/KpiCard";

type MarketingOverview = {
  coupons?: { active?: number; totalRedemptions?: number; totalDiscountVnd?: string | number };
  campaigns?: { running?: number; totalSpendVnd?: string | number; attributedValueVnd?: string | number };
  newsletter?: { subscribers?: number };
  topCampaigns?: Campaign[];
};

type CampaignStats = {
  sent?: number;
  opened?: number;
  clicked?: number;
  converted?: number;
  spendVnd?: string | number;
  convertedValueVnd?: string | number;
  ctr?: number;
  cvr?: number;
  roas?: number | null;
};

type Campaign = {
  id: string;
  code: string;
  name: string;
  channel: string;
  objective: string;
  status: string;
  budgetVnd?: string | number;
  stats?: CampaignStats;
  startsAt?: string;
  endsAt?: string;
};

type Coupon = {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue?: string | number;
  maxDiscountVnd?: string | number | null;
  minOrderVnd?: string | number;
  usageLimit?: number | null;
  /** Prisma include shape: usage is returned as _count.redemptions. */
  _count?: { redemptions?: number };
  perUserLimit?: number;
  status: string;
};

type Subscriber = { id: string; email: string; status: string; createdAt: string };

type CreateCouponBody = {
  code: string;
  name: string;
  discountType: string;
  discountValue: string;
  maxDiscountVnd?: string;
  minOrderVnd?: string;
  startsAt: string;
  endsAt: string;
  usageLimit?: number;
  perUserLimit: number;
};

const CAMPAIGN_CHANNELS = ["EMAIL", "SMS", "PUSH", "BANNER", "SOCIAL", "AFFILIATE"];
const CAMPAIGN_OBJECTIVES = ["AWARENESS", "TRAFFIC", "LEADS", "SALES"];
const COUPON_TYPES = ["PERCENTAGE", "FIXED"];

/** Giá trị DatePicker (dayjs) — lấy từ tham số `date` của disabledDate, luôn là Dayjs đơn. */
type PickerValue = NonNullable<Parameters<NonNullable<DatePickerProps["disabledDate"]>>[0]>;

const vnd = (value: string | number | null | undefined) => `${Number(value ?? 0).toLocaleString("vi-VN")} ₫`;
const metric = (value: number | null | undefined, suffix: string) =>
  `${Number(value ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}${suffix}`;
const token = () => localStorage.getItem("autonova_token");

function couponValueText(coupon: Coupon) {
  if (coupon.discountType === "PERCENTAGE") {
    return `${(Number(coupon.discountValue ?? 0) / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
  }
  return vnd(coupon.discountValue);
}

export default function AdminMarketing() {
  const { message } = App.useApp();
  const [overview, setOverview] = useState<MarketingOverview | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [showCampaignForm, setShowCampaignForm] = useState(false);
  const [showCouponForm, setShowCouponForm] = useState(false);

  const [cCode, setCCode] = useState("");
  const [cName, setCName] = useState("");
  const [cChannel, setCChannel] = useState(CAMPAIGN_CHANNELS[0]);
  const [cObjective, setCObjective] = useState("SALES");
  const [cBudget, setCBudget] = useState("");
  const [cStartsAt, setCStartsAt] = useState<PickerValue | null>(null);
  const [cEndsAt, setCEndsAt] = useState<PickerValue | null>(null);

  const [pCode, setPCode] = useState("");
  const [pName, setPName] = useState("");
  const [pType, setPType] = useState("PERCENTAGE");
  const [pValue, setPValue] = useState("");
  const [pMaxDiscount, setPMaxDiscount] = useState("");
  const [pMinOrder, setPMinOrder] = useState("");
  const [pStartsAt, setPStartsAt] = useState<PickerValue | null>(null);
  const [pEndsAt, setPEndsAt] = useState<PickerValue | null>(null);
  const [pUsageLimit, setPUsageLimit] = useState("");
  const [pPerUserLimit, setPPerUserLimit] = useState("1");

  const [spendDrafts, setSpendDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError("");
    try {
      const auth = { token: token() };
      const [o, c, p, s] = await Promise.all([
        apiFetch<MarketingOverview>("/admin/marketing/overview", auth),
        apiFetch<Campaign[]>("/admin/campaigns", auth),
        apiFetch<Coupon[]>("/admin/coupons", auth),
        apiFetch<Subscriber[]>("/admin/newsletter/subscribers", auth),
      ]);
      setOverview(o);
      setCampaigns(Array.isArray(c) ? c : []);
      setCoupons(Array.isArray(p) ? p : []);
      setSubscribers(Array.isArray(s) ? s : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (error) void message.error(error);
  }, [error, message]);

  useEffect(() => {
    if (notice) void message.success(notice);
  }, [notice, message]);

  async function createCampaign() {
    if (!cCode.trim() || !cName.trim() || !cStartsAt || !cEndsAt) {
      setError("Vui lòng nhập đầy đủ mã, tên và thời gian bắt đầu/kết thúc của chiến dịch.");
      return;
    }
    const budget = cBudget.trim() ? Number(cBudget) : 0;
    if (!Number.isFinite(budget) || budget < 0) {
      setError("Ngân sách chiến dịch không hợp lệ.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/campaigns", {
        method: "POST",
        token: token(),
        body: JSON.stringify({
          code: cCode.trim(),
          name: cName.trim(),
          channel: cChannel,
          objective: cObjective,
          budgetVnd: String(Math.round(budget)),
          startsAt: cStartsAt.toISOString(),
          endsAt: cEndsAt.toISOString(),
        }),
      });
      setNotice(`Đã tạo chiến dịch ${cCode.trim()}.`);
      setCCode("");
      setCName("");
      setCBudget("");
      setCStartsAt(null);
      setCEndsAt(null);
      setShowCampaignForm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function setCampaignStatus(id: string, status: "RUNNING" | "PAUSED" | "COMPLETED") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice("Đã cập nhật trạng thái chiến dịch.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  async function recordSpend(id: string) {
    const amount = Number(spendDrafts[id] ?? "");
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Vui lòng nhập số tiền chi phí hợp lệ.");
      return;
    }
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/campaigns/${id}/spend`, {
        method: "POST",
        token: token(),
        body: JSON.stringify({ amountVnd: String(Math.round(amount)) }),
      });
      setSpendDrafts((prev) => ({ ...prev, [id]: "" }));
      setNotice("Đã ghi nhận chi phí cho chiến dịch.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  async function createCoupon() {
    const code = pCode.trim().toUpperCase();
    if (!code || !pName.trim() || !pValue.trim() || !pStartsAt || !pEndsAt) {
      setError("Vui lòng nhập đầy đủ mã, tên, giá trị và thời gian bắt đầu/kết thúc của coupon.");
      return;
    }
    const value = Number(pValue);
    if (!Number.isFinite(value) || value < 0) {
      setError("Giá trị giảm giá không hợp lệ.");
      return;
    }
    if (pType === "PERCENTAGE" && value > 5000) {
      setError("Giá trị PERCENTAGE tính theo basis points, tối đa 5000 (500 = 5%).");
      return;
    }
    const perUser = pPerUserLimit.trim() ? Number(pPerUserLimit) : 1;
    if (!Number.isFinite(perUser) || perUser < 1) {
      setError("Giới hạn mỗi người dùng không hợp lệ.");
      return;
    }
    if (pUsageLimit.trim() && (!Number.isFinite(Number(pUsageLimit)) || Number(pUsageLimit) < 1)) {
      setError("Giới hạn lượt dùng không hợp lệ.");
      return;
    }
    const body: CreateCouponBody = {
      code,
      name: pName.trim(),
      discountType: pType,
      discountValue: String(Math.round(value)),
      startsAt: pStartsAt.toISOString(),
      endsAt: pEndsAt.toISOString(),
      perUserLimit: Math.round(perUser),
      ...(pMaxDiscount.trim() ? { maxDiscountVnd: String(Math.round(Number(pMaxDiscount))) } : {}),
      ...(pMinOrder.trim() ? { minOrderVnd: String(Math.round(Number(pMinOrder))) } : {}),
      ...(pUsageLimit.trim() ? { usageLimit: Math.round(Number(pUsageLimit)) } : {}),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await apiFetch("/admin/coupons", {
        method: "POST",
        token: token(),
        body: JSON.stringify(body),
      });
      setNotice(`Đã tạo coupon ${code}.`);
      setPCode("");
      setPName("");
      setPValue("");
      setPMaxDiscount("");
      setPMinOrder("");
      setPStartsAt(null);
      setPEndsAt(null);
      setPUsageLimit("");
      setPPerUserLimit("1");
      setShowCouponForm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function setCouponStatus(id: string, status: "ACTIVE" | "DISABLED") {
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await apiFetch(`/admin/coupons/${id}/status`, {
        method: "PATCH",
        token: token(),
        body: JSON.stringify({ status }),
      });
      setNotice("Đã cập nhật trạng thái coupon.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId("");
    }
  }

  const cards = overview
    ? [
        ["Chiến dịch đang chạy", String(overview.campaigns?.running ?? 0)],
        ["Tổng chi tiêu", vnd(overview.campaigns?.totalSpendVnd ?? "0")],
        ["Giá trị quy về chiến dịch", vnd(overview.campaigns?.attributedValueVnd ?? "0")],
        ["Coupon đang hoạt động", String(overview.coupons?.active ?? 0)],
        ["Lượt dùng coupon", String(overview.coupons?.totalRedemptions ?? 0)],
        ["Người đăng ký newsletter", String(overview.newsletter?.subscribers ?? 0)],
      ]
    : [];

  const campaignColumns: TableProps<Campaign>["columns"] = [
    {
      title: "Mã",
      dataIndex: "code",
      render: (value: string) => <span className="font-mono text-xs">{value}</span>,
    },
    {
      title: "Tên",
      dataIndex: "name",
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    { title: "Kênh", dataIndex: "channel" },
    { title: "Mục tiêu", dataIndex: "objective" },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusTag status={value} /> },
    { title: "Ngân sách", dataIndex: "budgetVnd", render: (value: string | number | undefined) => vnd(value) },
    { title: "Chi tiêu", render: (_, c) => vnd(c.stats?.spendVnd ?? "0") },
    { title: "Giá trị", render: (_, c) => vnd(c.stats?.convertedValueVnd ?? "0") },
    { title: "CTR", render: (_, c) => metric(c.stats?.ctr, "%") },
    { title: "CVR", render: (_, c) => metric(c.stats?.cvr, "%") },
    { title: "ROAS", render: (_, c) => (c.stats?.roas == null ? "—" : metric(c.stats.roas, "x")) },
    {
      title: "Thao tác",
      render: (_, c) => (
        <Space wrap size={8}>
          {c.status === "RUNNING" ? (
            <Button size="small" loading={busyId === c.id} onClick={() => setCampaignStatus(c.id, "PAUSED")}>
              Tạm dừng
            </Button>
          ) : (
            <Button size="small" type="primary" loading={busyId === c.id} onClick={() => setCampaignStatus(c.id, "RUNNING")}>
              Chạy
            </Button>
          )}
          <Input
            type="number"
            min={0}
            value={spendDrafts[c.id] ?? ""}
            onChange={(e) => setSpendDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
            placeholder="Số tiền (₫)"
            aria-label={`Số tiền chi phí cho chiến dịch ${c.code}`}
            style={{ width: 112 }}
            disabled={busyId === c.id}
          />
          <Button size="small" loading={busyId === c.id} onClick={() => recordSpend(c.id)}>
            Ghi nhận chi phí
          </Button>
        </Space>
      ),
    },
  ];

  const couponColumns: TableProps<Coupon>["columns"] = [
    {
      title: "Mã",
      dataIndex: "code",
      render: (value: string) => <span className="font-mono text-xs">{value}</span>,
    },
    {
      title: "Tên",
      dataIndex: "name",
      render: (value: string) => <span className="font-semibold">{value}</span>,
    },
    { title: "Loại", dataIndex: "discountType" },
    { title: "Giá trị", render: (_, c) => couponValueText(c) },
    { title: "Đơn tối thiểu", render: (_, c) => vnd(c.minOrderVnd ?? 0) },
    {
      title: "Lượt dùng",
      render: (_, c) => (
        <span>
          {Number(c._count?.redemptions ?? 0)} / {c.usageLimit == null ? "∞" : Number(c.usageLimit)}
        </span>
      ),
    },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusTag status={value} /> },
    {
      title: "Thao tác",
      render: (_, c) =>
        c.status === "ACTIVE" ? (
          <Popconfirm
            title="Tắt coupon này?"
            okText="Tắt"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => setCouponStatus(c.id, "DISABLED")}
          >
            <Button size="small" danger loading={busyId === c.id}>
              Tắt
            </Button>
          </Popconfirm>
        ) : (
          <Button size="small" type="primary" loading={busyId === c.id} onClick={() => setCouponStatus(c.id, "ACTIVE")}>
            Bật
          </Button>
        ),
    },
  ];

  const subscriberColumns: TableProps<Subscriber>["columns"] = [
    { title: "Email", dataIndex: "email" },
    { title: "Trạng thái", dataIndex: "status", render: (value: string) => <StatusTag status={value} /> },
    {
      title: "Ngày đăng ký",
      dataIndex: "createdAt",
      render: (value: string) => <span className="text-xs">{new Date(value).toLocaleString("vi-VN")}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      {error && <Alert type="error" showIcon message={error} />}
      <Typography.Title level={3} style={{ marginTop: 0, marginBottom: 0 }}>Vận hành Marketing</Typography.Title>

      {!loaded ? (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <KpiCard key={i} title="" value="" loading />
          ))}
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          {cards.map(([label, value]) => (
            <KpiCard key={label} title={label} value={value} />
          ))}
        </section>
      )}

      <Card
        title="Chiến dịch"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded ? `${campaigns.length} chiến dịch` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowCampaignForm(true)}>
              Tạo mới
            </Button>
          </Space>
        }
      >
        <Table<Campaign>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 1080 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có chiến dịch"
                hint="Nhấn “Tạo mới” ở góc trên bên phải để tạo chiến dịch marketing đầu tiên."
              />
            ),
          }}
          columns={campaignColumns}
          dataSource={campaigns}
        />
        <Modal
          open={showCampaignForm}
          title="Tạo mới chiến dịch"
          okText="Tạo chiến dịch"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createCampaign()}
          onCancel={() => setShowCampaignForm(false)}
          width={720}
        >
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Điền thông tin rồi nhấn “Tạo chiến dịch” — form sẽ tự reset sau khi tạo.
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Mã chiến dịch">
              <Input value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="SUMMER_2025" />
            </Form.Item>
            <Form.Item label="Tên chiến dịch">
              <Input value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Flash sale hè" />
            </Form.Item>
            <Form.Item label="Kênh">
              <Select
                value={cChannel}
                onChange={(value) => setCChannel(value)}
                options={CAMPAIGN_CHANNELS.map((ch) => ({ label: ch, value: ch }))}
              />
            </Form.Item>
            <Form.Item label="Mục tiêu">
              <Select
                value={cObjective}
                onChange={(value) => setCObjective(value)}
                options={CAMPAIGN_OBJECTIVES.map((o) => ({ label: o, value: o }))}
              />
            </Form.Item>
            <Form.Item label="Ngân sách (₫)">
              <Input
                type="number"
                min={0}
                value={cBudget}
                onChange={(e) => setCBudget(e.target.value)}
                placeholder="50000000"
              />
            </Form.Item>
            <Form.Item label="Bắt đầu">
              <DatePicker showTime value={cStartsAt} onChange={(value) => setCStartsAt(value)} className="w-full" />
            </Form.Item>
            <Form.Item label="Kết thúc">
              <DatePicker showTime value={cEndsAt} onChange={(value) => setCEndsAt(value)} className="w-full" />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <Card
        title="Coupon"
        extra={
          <Space wrap>
            <Typography.Text type="secondary">
              {loaded ? `${coupons.length} coupon` : "Đang tải dữ liệu…"}
            </Typography.Text>
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowCouponForm(true)}>
              Tạo mới
            </Button>
          </Space>
        }
      >
        <Table<Coupon>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 860 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có coupon"
                hint="Nhấn “Tạo mới” ở góc trên bên phải để tạo mã giảm giá đầu tiên."
              />
            ),
          }}
          columns={couponColumns}
          dataSource={coupons}
        />
        <Modal
          open={showCouponForm}
          title="Tạo mới coupon"
          okText="Tạo coupon"
          cancelText="Hủy"
          confirmLoading={busy}
          onOk={() => void createCoupon()}
          onCancel={() => setShowCouponForm(false)}
          width={720}
        >
          <Typography.Paragraph type="secondary" style={{ fontSize: 12 }}>
            Điền thông tin rồi nhấn “Tạo coupon” — form sẽ tự reset sau khi tạo.
          </Typography.Paragraph>
          <Form layout="vertical" className="grid gap-x-6 sm:grid-cols-2">
            <Form.Item label="Mã coupon">
              <Input value={pCode} onChange={(e) => setPCode(e.target.value.toUpperCase())} placeholder="SUMMER10" />
            </Form.Item>
            <Form.Item label="Tên coupon">
              <Input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Giảm 10% mùa hè" />
            </Form.Item>
            <Form.Item label="Loại giảm giá">
              <Select
                value={pType}
                onChange={(value) => setPType(value)}
                options={COUPON_TYPES.map((t) => ({ label: t, value: t }))}
              />
            </Form.Item>
            <Form.Item
              label="Giá trị"
              extra="PERCENTAGE: basis points, tối đa 5000 (500 = 5%). FIXED: giá trị VND."
            >
              <Input type="number" min={0} value={pValue} onChange={(e) => setPValue(e.target.value)} placeholder="500" />
            </Form.Item>
            <Form.Item label="Giảm tối đa (₫)">
              <Input
                type="number"
                min={0}
                value={pMaxDiscount}
                onChange={(e) => setPMaxDiscount(e.target.value)}
                placeholder="Không bắt buộc"
              />
            </Form.Item>
            <Form.Item label="Đơn hàng tối thiểu (₫)">
              <Input
                type="number"
                min={0}
                value={pMinOrder}
                onChange={(e) => setPMinOrder(e.target.value)}
                placeholder="Không bắt buộc"
              />
            </Form.Item>
            <Form.Item label="Bắt đầu">
              <DatePicker showTime value={pStartsAt} onChange={(value) => setPStartsAt(value)} className="w-full" />
            </Form.Item>
            <Form.Item label="Kết thúc">
              <DatePicker showTime value={pEndsAt} onChange={(value) => setPEndsAt(value)} className="w-full" />
            </Form.Item>
            <Form.Item label="Giới hạn lượt dùng">
              <Input
                type="number"
                min={1}
                value={pUsageLimit}
                onChange={(e) => setPUsageLimit(e.target.value)}
                placeholder="Không bắt buộc"
              />
            </Form.Item>
            <Form.Item label="Giới hạn mỗi người">
              <Input type="number" min={1} value={pPerUserLimit} onChange={(e) => setPPerUserLimit(e.target.value)} />
            </Form.Item>
          </Form>
        </Modal>
      </Card>

      <Card
        title="Newsletter"
        extra={
          <Typography.Text type="secondary">
            {loaded
              ? `${overview?.newsletter?.subscribers ?? 0} người đăng ký · ${subscribers.length} bản ghi`
              : "Đang tải dữ liệu…"}
          </Typography.Text>
        }
      >
        <Table<Subscriber>
          size="middle"
          rowKey="id"
          loading={!loaded}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          scroll={{ x: 560 }}
          locale={{
            emptyText: (
              <TableEmpty
                title="Chưa có người đăng ký"
                hint="Email khách đăng ký nhận bản tin từ trang chủ sẽ xuất hiện tại đây."
              />
            ),
          }}
          columns={subscriberColumns}
          dataSource={subscribers.slice(0, 20)}
        />
      </Card>
    </div>
  );
}
