"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Button, Drawer } from "antd";
import { Popconfirm } from "antd";
import { X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatVND } from "@/lib/formatters";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { statusLabelVi } from "@/components/admin/antd/StatusTag";
import { StatusDotChip } from "@/components/admin/cockpit/StatusDotChip";
import { OrderAiPanel } from "@/components/orders/OrderAiPanel";
import { OrderDetailToolbar } from "@/components/orders/OrderDetailToolbar";
import {
  adminRefundReviewApiPath,
  buildAdminRefundReviewBody,
  canReviewOrderRefunds,
  isRequestedRefundStatus,
  type OrderRefundReviewAction,
} from "@/components/orders/OrderDetailActions";
import "../orders/order-print.css";
import {
  adminOrderDetailApiPath,
  formatOrderDateTimeVi,
  normalizeAdminOrderDetail,
  paymentEventLabelVi,
  type AdminOrderDetail,
  type AdminOrderDetailCoupon,
  type AdminOrderDetailMoney,
  type AdminOrderDetailPayment,
  type AdminOrderDetailQuote,
  type AdminOrderDetailRefund,
  type AdminOrderDetailReferral,
  type AdminOrderDetailReservation,
  type AdminOrderDetailTimelineEntry,
  type AdminOrderDetailTradeIn,
} from "@/lib/admin-orders-ui";

export type OrderDetailDrawerProps = {
  open: boolean;
  orderId: string | null;
  onClose: () => void;
  /** Staff role; omitted defaults to allowed because the drawer is staff-only. */
  role?: string | null;
};

type RefundBusyState = { refundId: string; action: OrderRefundReviewAction } | null;

const LEDGER_TYPE_LABELS_VI: Record<string, string> = {
  COMMISSION_ACCRUAL: "Trích hoa hồng",
  REVERSAL: "Hoàn tác",
  PAYOUT: "Chi trả",
  ADJUSTMENT: "Điều chỉnh",
};

function MutedDash() {
  return <span className="text-[#8a919e]">—</span>;
}

function DetailSection({
  title,
  empty,
  emptyHint = "Chưa có dữ liệu.",
  children,
}: {
  title: string;
  empty?: boolean;
  emptyHint?: string;
  children?: ReactNode;
}) {
  return (
    <section className="admin-glass-card rounded-xl p-4" aria-label={title}>
      <h3 className="mb-2 text-[12px] font-semibold uppercase leading-5 tracking-[0.06em] text-[#a2c9ff]">{title}</h3>
      {empty ? (
        <p className="py-1 text-[12px] leading-5 text-[#8a919e]">{emptyHint}</p>
      ) : (
        <div>{children}</div>
      )}
    </section>
  );
}

function InfoRow({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/[0.06] py-2 last:border-b-0">
      <span className="text-[12px] leading-5 text-[#8a919e]">{label}</span>
      <span
        className={`min-w-0 break-words text-right text-[12px] leading-5 text-[#d4e4fa] ${
          strong ? "font-semibold" : "font-medium"
        }`}
      >
        {children}
      </span>
    </div>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return (
    <h4 className="mb-1 mt-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#c0c7d4] first:mt-0">
      {children}
    </h4>
  );
}

function QuoteConfigSection({ quote }: { quote: AdminOrderDetailQuote | null }) {
  if (!quote) {
    return (
      <DetailSection title="Xe & cấu hình" empty emptyHint="Đơn hàng chưa có báo giá hoặc cấu hình xe.">
        {null}
      </DetailSection>
    );
  }
  const vehicle = quote.vehicle;
  const hasStructuredVehicle = Boolean(
    vehicle.modelName ||
      vehicle.trimName ||
      vehicle.colorName ||
      vehicle.options.length > 0 ||
      vehicle.batteryRental ||
      vehicle.promotions.length > 0,
  );
  if (!hasStructuredVehicle && quote.rawConfigFields.length === 0) {
    return (
      <DetailSection title="Xe & cấu hình" empty emptyHint="Báo giá chưa có cấu hình xe chi tiết.">
        {null}
      </DetailSection>
    );
  }
  const rental = vehicle.batteryRental;
  const rentalLabel = rental
    ? rental.mode?.toUpperCase() === "PURCHASE"
      ? "Mua pin kèm xe"
      : [
          "Thuê pin",
          rental.planName ?? rental.planCode ?? rental.planId,
          rental.monthlyFeeVnd ? `${formatVND(rental.monthlyFeeVnd)}/tháng` : null,
          rental.deductedVnd ? `Giảm giá xe ${formatVND(rental.deductedVnd)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")
    : null;

  return (
    <DetailSection title="Xe & cấu hình">
      {hasStructuredVehicle ? (
        <>
          <InfoRow label="Mẫu xe">
            {vehicle.modelName ?? <MutedDash />}
            {vehicle.modelSlug ? <span className="ml-1 text-[11px] text-[#8a919e]">({vehicle.modelSlug})</span> : null}
          </InfoRow>
          <InfoRow label="Phiên bản">{vehicle.trimName ?? <MutedDash />}</InfoRow>
          <InfoRow label="Màu ngoại thất">{vehicle.colorName ?? <MutedDash />}</InfoRow>
          <InfoRow label="Tùy chọn">
            {vehicle.options.length === 0 ? (
              <MutedDash />
            ) : (
              <ul className="space-y-1">
                {vehicle.options.map((option, index) => (
                  <li key={`${option.name}-${index}`} className="flex flex-wrap justify-end gap-2">
                    <span>{option.name}</span>
                    {option.priceVnd ? (
                      <span className="text-[#8a919e]">+{formatVND(option.priceVnd)}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </InfoRow>
          <InfoRow label="Pin / thuê pin">{rentalLabel ?? <MutedDash />}</InfoRow>
          <InfoRow label="Khuyến mãi báo giá">
            {vehicle.promotions.length === 0 ? (
              <MutedDash />
            ) : (
              <ul className="space-y-1">
                {vehicle.promotions.map((promotion, index) => (
                  <li key={`${promotion.code ?? promotion.name ?? "promo"}-${index}`}>
                    {[promotion.code, promotion.name].filter(Boolean).join(" · ") || "Khuyến mãi"}
                    {promotion.discountVnd ? (
                      <span className="text-[#34d399]"> · -{formatVND(promotion.discountVnd)}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </InfoRow>
        </>
      ) : (
        <>
          {quote.rawConfigFields.map((field) => (
            <InfoRow key={field.label} label={field.label}>
              {field.value}
            </InfoRow>
          ))}
        </>
      )}
      <InfoRow label="Báo giá">
        {quote.id ? <span className="font-mono text-[11px]">{quote.id}</span> : <MutedDash />}
        {quote.totalVnd ? <span className="ml-2 text-[#c0c7d4]">{formatVND(quote.totalVnd)}</span> : null}
      </InfoRow>
      {quote.expiresAt ? <InfoRow label="Hiệu lực báo giá đến">{formatOrderDateTimeVi(quote.expiresAt)}</InfoRow> : null}
    </DetailSection>
  );
}

function FinanceSection({ money }: { money: AdminOrderDetailMoney }) {
  const hasDiscount = money.discountVnd !== "0";
  const hasTradeIn = money.tradeInCreditVnd !== "0";
  const hasCommission = money.commissionVnd !== "0" || money.commissionRateBps > 0;
  const hasRefund = money.refundsTotalVnd !== "0" || money.refundsTotalVnd.startsWith("-");
  return (
    <DetailSection title="Tài chính">
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
          <span className="block text-[11px] leading-4 text-[#8a919e]">Thành tiền phải trả</span>
          <strong className="mt-1 block break-words text-[15px] font-semibold leading-6 text-[#d4e4fa]">
            {formatVND(money.netPayableVnd)}
          </strong>
        </div>
        <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
          <span className="block text-[11px] leading-4 text-[#8a919e]">Đã thanh toán</span>
          <strong className="mt-1 block break-words text-[15px] font-semibold leading-6 text-[#34d399]">
            {formatVND(money.paidTotalVnd)}
          </strong>
        </div>
      </div>
      <InfoRow label="Giá trị đơn hàng" strong>
        {formatVND(money.amountVnd)}
      </InfoRow>
      <InfoRow label="Giảm giá mã khuyến mãi">
        {hasDiscount ? (
          <span className="text-[#34d399]">-{formatVND(money.discountVnd)}</span>
        ) : (
          <MutedDash />
        )}
      </InfoRow>
      <InfoRow label="Thu cũ đổi mới (đã trừ vào giá)">
        {hasTradeIn ? (
          <span className="text-[#34d399]">-{formatVND(money.tradeInCreditVnd)}</span>
        ) : (
          <MutedDash />
        )}
      </InfoRow>
      <InfoRow label="Tiền đặt cọc">{formatVND(money.depositVnd)}</InfoRow>
      <InfoRow label="Hoa hồng nền tảng">
        {hasCommission ? (
          <>
            {formatVND(money.commissionVnd)}
            {money.commissionRateBps > 0 ? (
              <span className="ml-1 text-[#8a919e]">
                ({(money.commissionRateBps / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%)
              </span>
            ) : null}
          </>
        ) : (
          <MutedDash />
        )}
      </InfoRow>
      <InfoRow label="Tổng giao dịch thanh toán">{formatVND(money.paymentsTotalVnd)}</InfoRow>
      <InfoRow label="Còn phải thu" strong>
        {money.remainingVnd !== "0" ? (
          <span className="text-[#fbbf24]">{formatVND(money.remainingVnd)}</span>
        ) : (
          <span className="text-[#34d399]">{formatVND(money.remainingVnd)}</span>
        )}
      </InfoRow>
      <InfoRow label="Tổng hoàn tiền">
        {hasRefund ? (
          <span className="text-[#ffb4ab]">{formatVND(money.refundsTotalVnd)}</span>
        ) : (
          <MutedDash />
        )}
      </InfoRow>
    </DetailSection>
  );
}

function PaymentCard({ payment }: { payment: AdminOrderDetailPayment }) {
  return (
    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusDotChip status={payment.status} label={statusLabelVi(payment.status)} />
          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#a2c9ff]">
            {payment.provider ?? "Không rõ cổng"}
          </span>
        </div>
        <strong className="text-[13px] font-semibold text-[#d4e4fa]">{formatVND(payment.amountVnd)}</strong>
      </div>
      <div className="mt-2 space-y-1 text-[11px] leading-4 text-[#8a919e]">
        <div className="flex flex-wrap justify-between gap-2">
          <span className="font-mono">{payment.id}</span>
          <span>{formatOrderDateTimeVi(payment.createdAt)}</span>
        </div>
        {payment.providerRef ? <div className="break-all">Mã tham chiếu: {payment.providerRef}</div> : null}
      </div>
      {payment.events.length === 0 ? (
        <p className="mt-2 text-[11px] text-[#8a919e]">Chưa có sự kiện thanh toán.</p>
      ) : (
        <ol className="mt-3 space-y-2 border-l border-white/10 pl-4" aria-label="Dòng sự kiện thanh toán">
          {payment.events.map((event) => (
            <li key={event.id} className="relative">
              <span
                aria-hidden
                className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#3b9dff]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[#d4e4fa]">{paymentEventLabelVi(event.type)}</span>
                <span className="text-[11px] text-[#8a919e]">{formatOrderDateTimeVi(event.createdAt)}</span>
              </div>
              <span className="block break-all text-[10px] uppercase tracking-wide text-[#8a919e]">
                {event.type}
                {event.providerEventId ? ` · ${event.providerEventId}` : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function RefundCard({ refund, children }: { refund: AdminOrderDetailRefund; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusDotChip status={refund.status} label={statusLabelVi(refund.status)} />
        <strong className="text-[13px] font-semibold text-[#ffb4ab]">{formatVND(refund.amountVnd)}</strong>
      </div>
      <div className="mt-2 space-y-1 text-[11px] leading-4 text-[#8a919e]">
        <div className="flex flex-wrap justify-between gap-2">
          <span className="font-mono">{refund.id}</span>
          <span>{formatOrderDateTimeVi(refund.createdAt)}</span>
        </div>
        <div>Lý do: {refund.reason ?? "—"}</div>
      </div>
      {children}
    </div>
  );
}

function ReservationSection({ reservation }: { reservation: AdminOrderDetailReservation | null }) {
  if (!reservation) {
    return (
      <DetailSection title="Phân bổ xe / VIN" empty emptyHint="Đơn hàng chưa có giữ chỗ hoặc xe được phân bổ.">
        {null}
      </DetailSection>
    );
  }
  const unit = reservation.vehicleUnit;
  return (
    <DetailSection title="Phân bổ xe / VIN">
      <InfoRow label="Trạng thái giữ chỗ">
        <StatusDotChip status={reservation.status} label={statusLabelVi(reservation.status)} />
      </InfoRow>
      <InfoRow label="Hết hạn giữ chỗ">{formatOrderDateTimeVi(reservation.expiresAt)}</InfoRow>
      {reservation.id ? (
        <InfoRow label="Mã giữ chỗ">
          <span className="font-mono text-[11px]">{reservation.id}</span>
        </InfoRow>
      ) : null}
      <InfoRow label="Xe vật lý">
        {unit ? (
          <span>
            {unit.vin ? <span className="font-mono">{unit.vin}</span> : "Chưa gán VIN"}
            {unit.modelName || unit.trimName ? (
              <span className="ml-1 text-[#8a919e]">
                {[unit.modelName, unit.trimName].filter(Boolean).join(" · ")}
              </span>
            ) : null}
          </span>
        ) : (
          <MutedDash />
        )}
      </InfoRow>
      {unit ? (
        <InfoRow label="Trạng thái xe">
          <StatusDotChip status={unit.status} label={statusLabelVi(unit.status)} />
        </InfoRow>
      ) : null}
      {reservation.vehicleUnitId && !unit ? (
        <InfoRow label="Mã xe vật lý">
          <span className="font-mono text-[11px]">{reservation.vehicleUnitId}</span>
        </InfoRow>
      ) : null}
    </DetailSection>
  );
}

function CouponSection({ coupon }: { coupon: AdminOrderDetailCoupon | null }) {
  if (!coupon) {
    return (
      <DetailSection title="Coupon / khuyến mãi" empty emptyHint="Đơn hàng không sử dụng mã giảm giá.">
        {null}
      </DetailSection>
    );
  }
  const discountTypeLabel =
    coupon.discountType === "PERCENTAGE"
      ? "Phần trăm"
      : coupon.discountType === "FIXED"
        ? "Số tiền cố định"
        : coupon.discountType;
  return (
    <DetailSection title="Coupon / khuyến mãi">
      <InfoRow label="Mã giảm giá" strong>
        {coupon.code ?? <MutedDash />}
      </InfoRow>
      <InfoRow label="Tên chương trình">{coupon.name ?? <MutedDash />}</InfoRow>
      {coupon.description ? <InfoRow label="Mô tả">{coupon.description}</InfoRow> : null}
      <InfoRow label="Loại giảm">{discountTypeLabel ?? <MutedDash />}</InfoRow>
      <InfoRow label="Giá trị giảm">
        {coupon.discountVnd !== null ? formatVND(coupon.discountVnd) : <MutedDash />}
      </InfoRow>
      {coupon.createdAt ? <InfoRow label="Thời điểm sử dụng">{formatOrderDateTimeVi(coupon.createdAt)}</InfoRow> : null}
    </DetailSection>
  );
}

function ReferralTradeInSection({
  referral,
  tradeIn,
  referralCode,
}: {
  referral: AdminOrderDetailReferral | null;
  tradeIn: AdminOrderDetailTradeIn | null;
  referralCode: string | null;
}) {
  return (
    <DetailSection title="Giới thiệu & thu cũ đổi mới">
      <SubHeading>Giới thiệu (referral)</SubHeading>
      {referral || referralCode ? (
        <>
          <InfoRow label="Mã giới thiệu" strong>
            {referral?.code ?? referralCode}
          </InfoRow>
          {referral?.status ? (
            <InfoRow label="Trạng thái">
              <StatusDotChip status={referral.status} label={statusLabelVi(referral.status)} />
            </InfoRow>
          ) : null}
          {referral?.rewardVnd !== null && referral?.rewardVnd !== undefined ? (
            <InfoRow label="Thưởng giới thiệu">{formatVND(referral.rewardVnd)}</InfoRow>
          ) : null}
          {referral?.referrerName ? <InfoRow label="Người giới thiệu">{referral.referrerName}</InfoRow> : null}
          {referral?.qualifiedAt ? (
            <InfoRow label="Đủ điều kiện lúc">{formatOrderDateTimeVi(referral.qualifiedAt)}</InfoRow>
          ) : null}
          {referral?.rewardedAt ? (
            <InfoRow label="Xác nhận thưởng lúc">{formatOrderDateTimeVi(referral.rewardedAt)}</InfoRow>
          ) : null}
        </>
      ) : (
        <p className="mb-3 text-[12px] leading-5 text-[#8a919e]">Đơn hàng không sử dụng mã giới thiệu.</p>
      )}

      <div className="mt-4 border-t border-white/[0.06] pt-3">
        <SubHeading>Thu cũ đổi mới (trade-in)</SubHeading>
        {tradeIn ? (
          <>
            {tradeIn.brand || tradeIn.model ? (
              <InfoRow label="Xe cũ">
                {[tradeIn.brand, tradeIn.model, tradeIn.year ? String(tradeIn.year) : null].filter(Boolean).join(" · ")}
              </InfoRow>
            ) : null}
            {tradeIn.plate ? <InfoRow label="Biển số">{tradeIn.plate}</InfoRow> : null}
            {tradeIn.mileageKm !== null ? (
              <InfoRow label="Số km">
                {tradeIn.mileageKm.toLocaleString("vi-VN")} km
              </InfoRow>
            ) : null}
            {tradeIn.status ? (
              <InfoRow label="Trạng thái">
                <StatusDotChip status={tradeIn.status} label={statusLabelVi(tradeIn.status)} />
              </InfoRow>
            ) : null}
            {tradeIn.offerVnd !== null ? (
              <InfoRow label="Giá trị định giá">{formatVND(tradeIn.offerVnd)}</InfoRow>
            ) : null}
            {tradeIn.creditVnd !== null ? (
              <InfoRow label="Giá trị đã áp dụng" strong>
                {formatVND(tradeIn.creditVnd)}
              </InfoRow>
            ) : null}
            {tradeIn.offerNote ? <InfoRow label="Ghi chú định giá">{tradeIn.offerNote}</InfoRow> : null}
            {tradeIn.rejectionReason ? <InfoRow label="Lý do từ chối">{tradeIn.rejectionReason}</InfoRow> : null}
            {tradeIn.id ? (
              <InfoRow label="Mã yêu cầu">
                <span className="font-mono text-[11px]">{tradeIn.id}</span>
              </InfoRow>
            ) : null}
          </>
        ) : (
          <p className="text-[12px] leading-5 text-[#8a919e]">Đơn hàng không áp dụng thu cũ đổi mới.</p>
        )}
      </div>
    </DetailSection>
  );
}

function TimelineList({ entries }: { entries: AdminOrderDetailTimelineEntry[] }) {
  return (
    <ol className="mt-1 space-y-3 border-l border-white/10 pl-4">
      {entries.map((entry) => (
        <li key={entry.id} className="relative">
          <span
            aria-hidden
            className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-[#a2c9ff]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#d4e4fa]">{entry.label}</span>
            <span className="text-[11px] text-[#8a919e]">{formatOrderDateTimeVi(entry.at)}</span>
          </div>
          {entry.description ? (
            <p className="mt-0.5 break-words text-[11px] leading-4 text-[#c0c7d4]">{entry.description}</p>
          ) : null}
          {entry.kind?.toUpperCase() === "AUDIT" && entry.status ? (
            <span className="mt-0.5 block break-all text-[10px] uppercase tracking-wide text-[#8a919e]">
              {entry.status}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function DetailBody({
  detail,
  role,
  refundBusy,
  onReviewRefund,
}: {
  detail: AdminOrderDetail;
  role?: string | null;
  refundBusy: RefundBusyState;
  onReviewRefund: (refundId: string, action: OrderRefundReviewAction) => void;
}) {
  const dealerText = detail.dealer
    ? [detail.dealer.name ?? detail.dealer.id, detail.dealer.province].filter(Boolean).join(" · ") || "—"
    : detail.dealerId ?? "—";
  return (
    <div className="order-print-root space-y-4">
      <OrderDetailToolbar orderId={detail.id} variant="dark" />
      <DetailSection title="Tổng quan đơn">
        <InfoRow label="Trạng thái">
          <StatusDotChip status={detail.status} label={statusLabelVi(detail.status)} />
        </InfoRow>
        <InfoRow label="Ngày tạo">{formatOrderDateTimeVi(detail.createdAt)}</InfoRow>
        <InfoRow label="Mã đơn">
          <span className="select-all break-all font-mono text-[11px]">{detail.id || "—"}</span>
        </InfoRow>
        <InfoRow label="Đại lý">{dealerText}</InfoRow>
        <InfoRow label="Chiến dịch">{detail.campaignCode ?? <MutedDash />}</InfoRow>
        <InfoRow label="Mã giới thiệu">{detail.referralCode ?? <MutedDash />}</InfoRow>
        {detail.updatedAt ? (
          <InfoRow label="Cập nhật gần nhất">{formatOrderDateTimeVi(detail.updatedAt)}</InfoRow>
        ) : null}
      </DetailSection>

      <DetailSection
        title="Khách hàng"
        empty={!detail.user && !detail.userId}
        emptyHint="Đơn hàng không có thông tin khách hàng."
      >
        <InfoRow label="Họ tên">{detail.user?.name ?? <MutedDash />}</InfoRow>
        <InfoRow label="Thư điện tử">{detail.user?.email ?? <MutedDash />}</InfoRow>
        {detail.user?.phone ? <InfoRow label="Điện thoại">{detail.user.phone}</InfoRow> : null}
        {detail.user?.id || detail.userId ? (
          <InfoRow label="Mã khách hàng">
            <span className="font-mono text-[11px]">{detail.user?.id ?? detail.userId}</span>
          </InfoRow>
        ) : null}
      </DetailSection>

      <QuoteConfigSection quote={detail.quote} />

      <FinanceSection money={detail.money} />

      <DetailSection
        title="Thanh toán"
        empty={detail.payments.length === 0}
        emptyHint="Chưa có giao dịch thanh toán nào cho đơn hàng này."
      >
        <div className="space-y-3">
          {detail.payments.map((payment) => (
            <PaymentCard key={payment.id} payment={payment} />
          ))}
        </div>
      </DetailSection>

      <DetailSection
        title="Hoàn tiền"
        empty={detail.refunds.length === 0}
        emptyHint="Chưa có yêu cầu hoàn tiền cho đơn hàng này."
      >
        <div className="space-y-3">
          {detail.refunds.map((refund) => (
            <RefundCard key={refund.id} refund={refund}>
              {canReviewOrderRefunds(role) && isRequestedRefundStatus(refund.status) ? (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
                  <Popconfirm
                    title="Duyệt yêu cầu hoàn tiền này?"
                    description={`Hoàn ${formatVND(refund.amountVnd)} cho khách hàng.`}
                    okText="Duyệt hoàn tiền"
                    cancelText="Hủy"
                    disabled={refundBusy !== null}
                    onConfirm={() => onReviewRefund(refund.id, "approve")}
                  >
                    <Button
                      type="primary"
                      size="small"
                      loading={refundBusy?.refundId === refund.id && refundBusy.action === "approve"}
                      disabled={refundBusy !== null}
                      className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
                    >
                      Duyệt hoàn tiền
                    </Button>
                  </Popconfirm>
                  <Popconfirm
                    title="Từ chối yêu cầu hoàn tiền này?"
                    description="Khoản thanh toán được giữ nguyên và khách hàng sẽ được thông báo."
                    okText="Từ chối"
                    cancelText="Hủy"
                    disabled={refundBusy !== null}
                    onConfirm={() => onReviewRefund(refund.id, "reject")}
                  >
                    <Button
                      danger
                      size="small"
                      loading={refundBusy?.refundId === refund.id && refundBusy.action === "reject"}
                      disabled={refundBusy !== null}
                      className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
                    >
                      Từ chối
                    </Button>
                  </Popconfirm>
                </div>
              ) : null}
            </RefundCard>
          ))}
        </div>
      </DetailSection>

      <ReservationSection reservation={detail.reservation} />

      <CouponSection coupon={detail.coupon} />

      <ReferralTradeInSection
        referral={detail.referral}
        tradeIn={detail.tradeIn}
        referralCode={detail.referralCode}
      />

      {detail.ledgerEntries.length > 0 ? (
        <DetailSection title="Bút toán sổ cái liên quan">
          <div className="space-y-2">
            {detail.ledgerEntries.map((entry) => (
              <div key={entry.id} className="rounded-lg border border-white/5 bg-[#010f1f]/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#d4e4fa]">
                    {entry.type ? (LEDGER_TYPE_LABELS_VI[entry.type] ?? entry.type) : "Bút toán"}
                  </span>
                  <strong
                    className={`text-[12px] font-semibold ${
                      entry.direction === "DEBIT" ? "text-[#ffb4ab]" : "text-[#34d399]"
                    }`}
                  >
                    {entry.direction === "DEBIT" ? "-" : "+"}
                    {formatVND(entry.amountVnd)}
                  </strong>
                </div>
                <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] leading-4 text-[#8a919e]">
                  <span>
                    {entry.direction ? statusLabelVi(entry.direction) : "—"}
                    {entry.marker ? ` · ${entry.marker}` : ""}
                  </span>
                  <span>{formatOrderDateTimeVi(entry.createdAt)}</span>
                </div>
                {entry.note ? <p className="mt-1 text-[11px] leading-4 text-[#c0c7d4]">{entry.note}</p> : null}
              </div>
            ))}
          </div>
        </DetailSection>
      ) : null}

      <DetailSection
        title="Lịch sử / audit timeline"
        empty={detail.timeline.length === 0}
        emptyHint="Chưa có lịch sử xử lý đơn hàng."
      >
        <TimelineList entries={detail.timeline} />
      </DetailSection>

      {detail.extraFields.length > 0 ? (
        <DetailSection title="Trường dữ liệu bổ sung">
          {detail.extraFields.map((field) => (
            <InfoRow key={field.label} label={field.label}>
              <span className="break-all">{field.value}</span>
            </InfoRow>
          ))}
        </DetailSection>
      ) : null}
    </div>
  );
}

export function OrderDetailDrawer({ open, orderId, onClose, role }: OrderDetailDrawerProps) {
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [refundBusy, setRefundBusy] = useState<RefundBusyState>(null);
  const [actionError, setActionError] = useState("");
  const requestSeqRef = useRef(0);
  const refundBusyRef = useRef(false);

  const load = useCallback(async () => {
    if (!orderId) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError("");
    const token = localStorage.getItem(STORAGE_KEYS.token);
    setAuthToken(token);
    if (!token) {
      if (seq === requestSeqRef.current) {
        setDetail(null);
        setLoading(false);
        setError("Vui lòng đăng nhập với tài khoản quản trị.");
      }
      return;
    }
    try {
      const raw = await apiFetch<unknown>(adminOrderDetailApiPath(orderId), { token });
      if (seq !== requestSeqRef.current) return;
      setDetail(normalizeAdminOrderDetail(raw, orderId));
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setDetail(null);
      setError(apiErrorMessageVi(err));
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, [orderId]);

  const reviewRefund = useCallback(
    async (refundId: string, action: OrderRefundReviewAction) => {
      if (refundBusyRef.current) return;
      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        setActionError("Vui lòng đăng nhập với tài khoản quản trị để xử lý hoàn tiền.");
        return;
      }
      refundBusyRef.current = true;
      setRefundBusy({ refundId, action });
      setActionError("");
      try {
        await apiFetch(adminRefundReviewApiPath(refundId, action), {
          method: "POST",
          token,
          body: JSON.stringify(buildAdminRefundReviewBody()),
        });
        await load();
      } catch (err) {
        setActionError(apiErrorMessageVi(err));
      } finally {
        refundBusyRef.current = false;
        setRefundBusy(null);
      }
    },
    [load],
  );

  useEffect(() => {
    if (!open || !orderId) {
      requestSeqRef.current += 1;
      setLoading(false);
      setError("");
      setRefundBusy(null);
      setActionError("");
      refundBusyRef.current = false;
      return;
    }
    setDetail(null);
    setRefundBusy(null);
    setActionError("");
    refundBusyRef.current = false;
    void load();
  }, [open, orderId, load]);

  const effectiveId = detail?.id || orderId || "";
  const shortId = effectiveId ? effectiveId.slice(-8) : "";

  return (
    <Drawer
      open={open}
      onClose={onClose}
      placement="right"
      size="min(94vw, 760px)"
      closable={false}
      destroyOnHidden={false}
      rootClassName="admin-order-detail-root"
      title={
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[15px] font-semibold leading-6 text-[#d4e4fa]">
            Chi tiết đơn hàng{shortId ? ` #${shortId}` : ""}
          </span>
          <span className="truncate text-[11px] font-normal leading-4 text-[#8a919e]">
            {detail
              ? `${statusLabelVi(detail.status)}${detail.createdAt ? ` · ${formatOrderDateTimeVi(detail.createdAt)}` : ""}`
              : loading
                ? "Đang tải chi tiết…"
                : "Chi tiết đơn hàng"}
          </span>
        </div>
      }
      extra={
        <Button
          type="text"
          aria-label="Đóng chi tiết đơn"
          icon={<X aria-hidden size={18} />}
          onClick={onClose}
          className="inline-flex min-h-11 min-w-11 items-center justify-center focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
        />
      }
      styles={{
        section: {
          background: "#0d1c2d",
          color: "#d4e4fa",
          borderLeft: "1px solid rgba(255, 255, 255, 0.08)",
        },
        header: {
          background: "#122131",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
        },
        body: {
          background: "#0d1c2d",
          padding: 16,
        },
        mask: {
          background: "rgba(1, 15, 31, 0.72)",
        },
      }}
    >
      {loading && !detail ? (
        <div className="space-y-3">
          <div aria-busy="true" className="space-y-3">
            {[0, 1, 2].map((item) => (
              <div
                key={item}
                className="h-24 animate-pulse rounded-xl border border-white/5 bg-white/5 motion-reduce:animate-none"
              />
            ))}
          </div>
          <p role="status" className="text-[12px] text-[#8a919e]">
            Đang tải chi tiết đơn hàng…
          </p>
        </div>
      ) : error ? (
        <Alert
          type="error"
          showIcon
          title="Không tải được chi tiết đơn hàng"
          description={error}
          action={
            <Button
              size="small"
              onClick={() => void load()}
              className="min-h-11 focus-visible:ring-2 focus-visible:ring-[#3b9dff]"
            >
              Thử lại
            </Button>
          }
        />
      ) : detail ? (
        <div className="space-y-4">
          {actionError ? (
            <Alert
              role="alert"
              type="error"
              showIcon
              title="Không thực hiện được thao tác hoàn tiền"
              description={actionError}
            />
          ) : null}
          <DetailBody
            detail={detail}
            role={role}
            refundBusy={refundBusy}
            onReviewRefund={(refundId, action) => void reviewRefund(refundId, action)}
          />
          <OrderAiPanel
            surface="admin"
            orderId={detail.id}
            token={authToken}
            role={role}
            variant="dark"
          />
        </div>
      ) : (
        <Alert type="warning" showIcon title="Chưa có dữ liệu chi tiết đơn hàng." />
      )}
    </Drawer>
  );
}
