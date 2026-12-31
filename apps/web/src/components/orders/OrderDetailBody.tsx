"use client";

import type { ReactNode } from "react";
import { OrderDetailToolbar } from "@/components/orders/OrderDetailToolbar";
import "./order-print.css";
import {
  couponTypeLabelVi,
  formatCouponValueVi,
  formatOrderDateVi,
  formatOrderJson,
  formatOrderMoneyVi,
  hasPositiveMoney,
  orderDetailStatusLabelVi,
  orderStatusLabelVi,
  paymentStatusLabelVi,
  readOrderConfiguration,
  refundStatusLabelVi,
  timelineKindLabelVi,
  type OrderDetail,
  type OrderDetailTimelineEntry,
} from "@/lib/order-detail";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2 py-1 text-xs">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-semibold text-slate-900">{children}</span>
    </div>
  );
}

function EmptyLine({ children = "Không có dữ liệu." }: { children?: ReactNode }) {
  return <p className="text-xs text-slate-500">{children}</p>;
}

function MoneyGrid({ detail }: { detail: OrderDetail }) {
  const totals = detail.totals;
  return (
    <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
      <InfoRow label="Tổng báo giá gốc">{formatOrderMoneyVi(totals.quoteTotalVnd)}</InfoRow>
      <InfoRow label="Giá trị đơn (sau thu cũ)">{formatOrderMoneyVi(totals.amountVnd)}</InfoRow>
      <InfoRow label="Thu cũ đổi mới">{formatOrderMoneyVi(totals.tradeInCreditVnd)}</InfoRow>
      <InfoRow label="Chiết khấu mã giảm giá">-{formatOrderMoneyVi(totals.discountVnd)}</InfoRow>
      <InfoRow label="Số tiền phải trả">{formatOrderMoneyVi(totals.payableVnd)}</InfoRow>
      <InfoRow label="Tiền đặt cọc">{formatOrderMoneyVi(totals.depositVnd)}</InfoRow>
      <InfoRow label="Đã thu">{formatOrderMoneyVi(totals.paidVnd)}</InfoRow>
      <InfoRow label="Cọc còn thiếu">{formatOrderMoneyVi(totals.outstandingDepositVnd)}</InfoRow>
      <InfoRow label="Hoàn tiền đang chờ">{formatOrderMoneyVi(totals.refundPendingVnd)}</InfoRow>
      <InfoRow label="Đã hoàn tiền">{formatOrderMoneyVi(totals.refundedVnd)}</InfoRow>
      {totals.commissionVnd !== undefined && (
        <InfoRow label="Hoa hồng nền tảng">{formatOrderMoneyVi(totals.commissionVnd)}</InfoRow>
      )}
    </div>
  );
}

function timelineDetailVi(entry: OrderDetailTimelineEntry): string {
  switch (entry.kind) {
    case "ORDER_CREATED":
      return orderStatusLabelVi(entry.status);
    case "RESERVATION_CREATED":
      return `Giữ chỗ ${entry.reservationId || "—"} · ${orderDetailStatusLabelVi(entry.status)}`;
    case "PAYMENT_CREATED":
      return `Thanh toán ${entry.paymentId || "—"} · ${paymentStatusLabelVi(entry.status)} · ${formatOrderMoneyVi(entry.amountVnd)}`;
    case "PAYMENT_EVENT":
      return `Sự kiện ${entry.eventType || "—"} · thanh toán ${entry.paymentId || "—"} · ${paymentStatusLabelVi(entry.paymentStatus)}`;
    case "REFUND_CREATED":
      return `Hoàn tiền ${entry.refundId || "—"} · ${refundStatusLabelVi(entry.status)} · ${formatOrderMoneyVi(entry.amountVnd)}`;
    case "AUDIT":
      return `${entry.action || "—"} · ${entry.resource || "—"}${entry.resourceId ? ` (${entry.resourceId})` : ""}`;
    default:
      return entry.status ? orderDetailStatusLabelVi(entry.status) : "—";
  }
}

export function OrderDetailBody({ detail }: { detail: OrderDetail }) {
  const configuration = readOrderConfiguration(detail);
  const payments = Array.isArray(detail.payments) ? detail.payments : [];
  const refunds = Array.isArray(detail.refunds) ? detail.refunds : [];
  const timeline = Array.isArray(detail.timeline) ? detail.timeline : [];
  const ledgerEntries = Array.isArray(detail.ledgerEntries) ? detail.ledgerEntries : null;
  const auditLogs = Array.isArray(detail.auditLogs) ? detail.auditLogs : null;
  const statusLabel = orderStatusLabelVi(detail.status);

  return (
    <div className="order-print-root space-y-4">
      <OrderDetailToolbar orderId={detail.id} />
      <div className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Mã đơn hàng</p>
          <p className="break-all font-mono text-sm font-bold text-slate-950">{detail.id}</p>
          <p className="mt-1 text-xs text-slate-500">Ngày tạo: {formatOrderDateVi(detail.createdAt)}</p>
        </div>
        <span className="inline-flex items-center rounded-full border border-[#0066CC]/20 bg-blue-50 px-3 py-1 text-xs font-bold text-[#0066CC]">
          {statusLabel}
        </span>
      </div>

      <Section title={"Khách hàng & showroom"}>
        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          <div>
            <InfoRow label="Khách hàng">{detail.user?.name || "—"}</InfoRow>
            <InfoRow label="Email">{detail.user?.email || "—"}</InfoRow>
            <InfoRow label="Mã khách hàng">{detail.user?.id || "—"}</InfoRow>
          </div>
          <div>
            <InfoRow label="Showroom">{detail.dealer?.name || "—"}</InfoRow>
            <InfoRow label="Địa chỉ">{detail.dealer?.address || "—"}</InfoRow>
            <InfoRow label="Điện thoại">{detail.dealer?.phone || "—"}</InfoRow>
          </div>
        </div>
      </Section>

      <Section title={"Cấu hình xe & báo giá"}>
        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          <InfoRow label="Mẫu xe">{configuration.modelName || "—"}</InfoRow>
          <InfoRow label="Phiên bản">{configuration.trimName || "—"}</InfoRow>
          <InfoRow label="Màu xe">{configuration.colorName || "—"}</InfoRow>
          <InfoRow label="Số tùy chọn">{configuration.optionCount.toLocaleString("vi-VN")}</InfoRow>
          <InfoRow label="Tổng báo giá">{detail.quote ? formatOrderMoneyVi(detail.quote.totalVnd) : "—"}</InfoRow>
          <InfoRow label="Trạng thái báo giá">{detail.quote ? orderDetailStatusLabelVi(detail.quote.status) : "—"}</InfoRow>
          <InfoRow label="Hết hạn báo giá">{formatOrderDateVi(detail.quote?.expiresAt)}</InfoRow>
          <InfoRow label="Mã chiến dịch">{detail.campaignCode || "—"}</InfoRow>
          <InfoRow label="Mã giới thiệu">{detail.referralCode || "—"}</InfoRow>
        </div>
        <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]">
            Cấu hình kỹ thuật (config)
          </summary>
          <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-[11px] text-slate-700">
            {formatOrderJson(detail.quote?.config)}
          </pre>
        </details>
        <details className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]">
            Báo giá gốc (snapshot)
          </summary>
          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words text-[11px] text-slate-700">
            {formatOrderJson(detail.quote?.snapshot)}
          </pre>
        </details>
      </Section>

      <Section title="Tổng hợp thanh toán">
        <MoneyGrid detail={detail} />
      </Section>

      <Section title={"Thanh toán & sự kiện"}>
        {payments.length === 0 ? (
          <EmptyLine>Chưa có giao dịch thanh toán.</EmptyLine>
        ) : (
          <div className="space-y-2">
            {payments.map((payment) => {
              const events = Array.isArray(payment.events) ? payment.events : [];
              return (
                <div key={payment.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{payment.id}</span>
                      <span className="ml-2 text-slate-500">{payment.provider}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{formatOrderMoneyVi(payment.amountVnd)}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {paymentStatusLabelVi(payment.status)}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">Tạo lúc: {formatOrderDateVi(payment.createdAt)}</p>
                  {events.length > 0 ? (
                    <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                      {events.map((event) => (
                        <li key={event.id} className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-600">
                          <span className="font-semibold">{event.type}</span>
                          <span>{formatOrderDateVi(event.createdAt)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-[11px] text-slate-500">Chưa có sự kiện thanh toán.</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <Section title="Hoàn tiền">
        {refunds.length === 0 ? (
          <EmptyLine>Không có yêu cầu hoàn tiền.</EmptyLine>
        ) : (
          <div className="space-y-2">
            {refunds.map((refund) => (
              <div key={refund.id} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-amber-900">{refund.id}</span>
                  <span className="font-bold text-amber-900">{formatOrderMoneyVi(refund.amountVnd)}</span>
                </div>
                <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] text-amber-800">
                  <span>{refundStatusLabelVi(refund.status)}</span>
                  <span>{formatOrderDateVi(refund.createdAt)}</span>
                </div>
                {refund.reason && <p className="mt-1 text-[11px] text-amber-800">Lý do: {refund.reason}</p>}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title={"Phân bổ xe & VIN"}>
        {detail.reservation ? (
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <InfoRow label="Trạng thái giữ chỗ">{orderDetailStatusLabelVi(detail.reservation.status)}</InfoRow>
            <InfoRow label="Hết hạn giữ chỗ">{formatOrderDateVi(detail.reservation.expiresAt)}</InfoRow>
            <InfoRow label="Mã giữ chỗ">{detail.reservation.id}</InfoRow>
            <InfoRow label="VIN">{detail.reservation.vehicleUnit?.vin || "Chưa gán VIN"}</InfoRow>
            <InfoRow label="Trạng thái xe">{detail.reservation.vehicleUnit ? orderDetailStatusLabelVi(detail.reservation.vehicleUnit.status) : "—"}</InfoRow>
            <InfoRow label="Mã xe vật lý">{detail.reservation.vehicleUnit?.id || "—"}</InfoRow>
          </div>
        ) : (
          <EmptyLine>Chưa có phân bổ giữ chỗ cho đơn hàng này.</EmptyLine>
        )}
      </Section>

      <Section title={"Mã giảm giá & ưu đãi"}>
        {detail.couponRedemption ? (
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <InfoRow label="Mã giảm giá">{detail.couponRedemption.coupon?.code || "—"}</InfoRow>
            <InfoRow label="Tên ưu đãi">{detail.couponRedemption.coupon?.name || "—"}</InfoRow>
            <InfoRow label="Loại giảm giá">{couponTypeLabelVi(detail.couponRedemption.coupon?.discountType)}</InfoRow>
            <InfoRow label="Giá trị giảm">
              {detail.couponRedemption.coupon
                ? formatCouponValueVi(
                    detail.couponRedemption.coupon.discountType,
                    detail.couponRedemption.coupon.discountValue,
                  )
                : "—"}
            </InfoRow>
            <InfoRow label="Giảm thực tế">{formatOrderMoneyVi(detail.couponRedemption.discountVnd)}</InfoRow>
            <InfoRow label="Trạng thái mã">{detail.couponRedemption.coupon ? orderDetailStatusLabelVi(detail.couponRedemption.coupon.status) : "—"}</InfoRow>
          </div>
        ) : (
          <EmptyLine>Không áp dụng mã giảm giá.</EmptyLine>
        )}
      </Section>

      <Section title="Giới thiệu bạn bè">
        {detail.referral ? (
          <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <InfoRow label="Mã giới thiệu">{detail.referral.code}</InfoRow>
            <InfoRow label="Trạng thái">{orderDetailStatusLabelVi(detail.referral.status)}</InfoRow>
            <InfoRow label="Loại thưởng">{detail.referral.rewardType}</InfoRow>
            <InfoRow label="Giá trị thưởng">{formatOrderMoneyVi(detail.referral.rewardVnd)}</InfoRow>
          </div>
        ) : (
          <EmptyLine>Không có giới thiệu bạn bè.</EmptyLine>
        )}
      </Section>

      <Section title="Thu cũ đổi mới">
        {detail.tradeInRequest ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
              <InfoRow label="Xe quy đổi">
                {detail.tradeInRequest.brand} {detail.tradeInRequest.model} ({detail.tradeInRequest.year})
              </InfoRow>
              <InfoRow label="Số km">{detail.tradeInRequest.mileageKm.toLocaleString("vi-VN")} km</InfoRow>
              <InfoRow label="Biển số">{detail.tradeInRequest.plate || "—"}</InfoRow>
              <InfoRow label="Trạng thái">{orderDetailStatusLabelVi(detail.tradeInRequest.status)}</InfoRow>
              <InfoRow label="Giá trị thu cũ">
                {detail.tradeInRequest.offerVnd !== null ? formatOrderMoneyVi(detail.tradeInRequest.offerVnd) : "—"}
              </InfoRow>
              <InfoRow label="Khấu trừ vào đơn">{formatOrderMoneyVi(detail.tradeInCreditVnd)}</InfoRow>
            </div>
            {detail.tradeInRequest.conditionNotes && (
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Tình trạng: {detail.tradeInRequest.conditionNotes}
              </p>
            )}
            {detail.tradeInRequest.offerNote && (
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Ghi chú báo giá: {detail.tradeInRequest.offerNote}
              </p>
            )}
            {Array.isArray(detail.tradeInRequest.photos) && detail.tradeInRequest.photos.length > 0 && (
              <p className="text-xs text-slate-600">
                Ảnh xe: {detail.tradeInRequest.photos.length.toLocaleString("vi-VN")} ảnh đính kèm
              </p>
            )}
          </div>
        ) : hasPositiveMoney(detail.tradeInCreditVnd) ? (
          <InfoRow label="Khấu trừ thu cũ đổi mới">{formatOrderMoneyVi(detail.tradeInCreditVnd)}</InfoRow>
        ) : (
          <EmptyLine>Không sử dụng xe thu cũ đổi mới.</EmptyLine>
        )}
      </Section>

      {ledgerEntries && (
        <Section title="Sổ cái đại lý">
          {ledgerEntries.length === 0 ? (
            <EmptyLine>Không có bút toán sổ cái cho đơn này.</EmptyLine>
          ) : (
            <div className="space-y-2">
              {ledgerEntries.map((entry) => (
                <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900">{entry.type}</span>
                    <span className="ml-2 text-slate-500">{orderDetailStatusLabelVi(entry.direction)}</span>
                    {entry.note && <p className="mt-0.5 text-[11px] text-slate-500">{entry.note}</p>}
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-slate-900">{formatOrderMoneyVi(entry.amountVnd)}</div>
                    <div className="text-[11px] text-slate-500">{formatOrderDateVi(entry.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      )}

      {auditLogs && (
        <Section title="Nhật ký kiểm toán">
          {auditLogs.length === 0 ? (
            <EmptyLine>Không có bản ghi kiểm toán cho đơn này.</EmptyLine>
          ) : (
            <div className="space-y-2">
              {auditLogs.map((audit) => (
                <div key={audit.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs">
                  <div>
                    <span className="font-semibold text-slate-900">{audit.action}</span>
                    <span className="ml-2 text-slate-500">
                      {audit.resource}
                      {audit.resourceId ? ` · ${audit.resourceId}` : ""}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">{formatOrderDateVi(audit.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </Section>
      )}

      <Section title="Dòng thời gian">
        {timeline.length === 0 ? (
          <EmptyLine>Chưa có mốc thời gian.</EmptyLine>
        ) : (
          <ol className="space-y-2">
            {timeline.map((entry, index) => (
              <li key={`${entry.kind}-${entry.at}-${index}`} className="flex gap-3">
                <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0066CC]" />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{timelineKindLabelVi(entry.kind)}</span>
                    <span className="text-[11px] text-slate-500">{formatOrderDateVi(entry.at)}</span>
                  </div>
                  <p className="mt-0.5 break-words text-[11px] text-slate-600">{timelineDetailVi(entry)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  );
}
