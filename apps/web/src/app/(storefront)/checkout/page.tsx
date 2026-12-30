"use client";

import { GROWTH_READY_EVENT, GROWTH_SESSION_EVENT, journeyHeaders } from "@/lib/growth-events";
import {
  assignmentFor,
  trackExperimentClick,
  trackExperimentImpression,
  type ExperimentAssignment,
} from "@/lib/experiments";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Lock, Mail, QrCode } from "lucide-react";
import { apiFetch, type Vehicle } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { MarketingBannerStrip } from "@/components/home/MarketingBannerStrip";
import {
  clearCheckoutAttemptKey,
  idempotencyKeyForAttempt,
  persistCheckoutAttemptKey,
  readCheckoutAttemptKey,
} from "@/lib/idempotency";

import { formatVND } from "@/lib/formatters";
import { getCarImage, getDisplayColorName, getDisplayVehicleName } from "@/lib/car-assets";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { applyTradeInCreditVnd, eligibleTradeInCredits, type TradeInCreditRequest } from "@/lib/trade-in-credit";

interface Dealer {
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
}

interface CouponPreview {
  code: string;
  name: string;
  discountType: string;
  discountValueVnd: string;
  discountVnd: string;
  grossAmountVnd: string;
  netAmountVnd: string;
}

interface ReferralValidationResponse {
  valid: boolean;
  referrerDisplayName?: string;
}

interface StoredConfiguredCar {
  vehicleName?: string;
  trimName?: string;
  trimId?: string;
  colorName?: string;
  colorHex?: string;
  totalVnd?: string;
  depositVnd?: string;
  slug?: string;
  vehicleBeforeDiscountVnd?: string;
  promotionDiscountVnd?: string;
  registrationFeeVnd?: string;
  plateFeeVnd?: string;
  otherFeesVnd?: string;
  batteryMode?: string;
  batteryRentalPlanId?: string;
  batteryRentalPlanName?: string;
  batteryRentalMonthlyFeeVnd?: string;
  batteryRentalDeductedVnd?: string;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const validHexColor = (value: unknown): string | null =>
  typeof value === "string" && HEX_COLOR_RE.test(value) ? value : null;

const asTrimmedString = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/** Reads the exact NestJS error message for referral failures when the server supplies one. */
function apiServerMessage(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const details = (err as { details?: unknown }).details;
  if (!details || typeof details !== "object") return null;
  const message = (details as { message?: unknown }).message;
  if (typeof message === "string" && message.length > 0) return message;
  if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
    return message.join(", ");
  }
  return null;
}

const normalizeReferralInput = (value: string): string => value.trim().toUpperCase();

/** Parses a server VND amount without ever going through a float. */
const toBigIntOrNull = (val: unknown): bigint | null => {
  if (typeof val !== "string" && typeof val !== "number" && typeof val !== "bigint") return null;
  try {
    return BigInt(val);
  } catch {
    return null;
  }
};

const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING_DEPOSIT: "Chờ thanh toán cọc",
  DEPOSIT_PAID: "Đã đặt cọc thành công",
  ALLOCATED: "Đã gán xe & số khung VIN",
  DELIVERED: "Đã bàn giao xe",
  CANCELLED: "Đã hủy đơn",
};

export default function Checkout() {
  const router = useRouter();
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [catalogVehicles, setCatalogVehicles] = useState<Vehicle[]>([]);
  // Empty until the user picks a real showroom from GET /dealers — never a hardcoded id.
  const [selectedDealerId, setSelectedDealerId] = useState("");
  const [dealersError, setDealersError] = useState(false);

  const [quoteId, setQuoteId] = useState("");
  const [configuredCar, setConfiguredCar] = useState<StoredConfiguredCar | null>(null);
  const [checkoutState, setCheckoutState] = useState<"loading" | "ready" | "missing">("loading");

  const [couponInput, setCouponInput] = useState("");
  const [couponResult, setCouponResult] = useState<CouponPreview | null>(null);
  const [couponError, setCouponError] = useState("");
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [campaignCode, setCampaignCode] = useState("");
  const couponInputRef = useRef<HTMLInputElement | null>(null);
  const [voucherOffer, setVoucherOffer] = useState<ExperimentAssignment>({
    experiment: "voucher_offer",
    group: "control",
    tracking: false,
  });
  const voucherOfferGroup = voucherOffer.tracking ? voucherOffer.group : null;

  const [referralInput, setReferralInput] = useState("");
  const [referralResult, setReferralResult] = useState<ReferralValidationResponse | null>(null);
  const [referralError, setReferralError] = useState("");
  const [validatingReferral, setValidatingReferral] = useState(false);
  const [tradeInRequests, setTradeInRequests] = useState<TradeInCreditRequest[]>([]);
  const [tradeInLoadState, setTradeInLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [selectedTradeInId, setSelectedTradeInId] = useState("");
  const referralValidationSeqRef = useRef(0);
  const referralValidationFlightRef = useRef<{ code: string; promise: Promise<void> } | null>(null);
  const referralValidatedCodeRef = useRef("");

  const [loading, setLoading] = useState(false);
  // One key per checkout attempt: a retry after a network error must return the
  // already-created order instead of placing a duplicate.
  const idempotencyKeyRef = useRef<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<any>(null);
  const [error, setError] = useState("");

  function loadDealers() {
    setDealersError(false);
    apiFetch<Dealer[]>("/dealers")
      .then((data) => setDealers(Array.isArray(data) ? data : []))
      .catch(() => setDealersError(true));
  }

  function loadTradeInCredits() {
    const token = localStorage.getItem(STORAGE_KEYS.token);
    if (!token) {
      setTradeInRequests([]);
      setTradeInLoadState("idle");
      return;
    }
    setTradeInLoadState("loading");
    apiFetch<TradeInCreditRequest[]>("/me/trade-in-requests", { token })
      .then((data) => {
        setTradeInRequests(Array.isArray(data) ? data : []);
        setTradeInLoadState("ready");
      })
      .catch(() => {
        setTradeInRequests([]);
        setSelectedTradeInId("");
        setTradeInLoadState("error");
      });
  }

  useEffect(() => {
    const savedQuote = localStorage.getItem(STORAGE_KEYS.quote);
    if (savedQuote) {
      setQuoteId(savedQuote);
      const savedAttempt = readCheckoutAttemptKey(savedQuote);
      if (savedAttempt) idempotencyKeyRef.current = savedAttempt;
    }

    const savedCar = localStorage.getItem(STORAGE_KEYS.configuredCar);
    let hasCheckoutContext = Boolean(savedQuote && savedCar);
    let parsedCar: StoredConfiguredCar | null = null;
    if (savedCar) {
      try {
        const parsed: unknown = JSON.parse(savedCar);
        parsedCar = parsed && typeof parsed === "object" ? (parsed as StoredConfiguredCar) : null;
        setConfiguredCar(parsedCar);
        if (!parsedCar) hasCheckoutContext = false;
      } catch {
        setConfiguredCar(null);
        hasCheckoutContext = false;
      }
    }
    setCheckoutState(hasCheckoutContext ? "ready" : "missing");

    const params = new URLSearchParams(window.location.search);
    const urlCampaign = params.get("campaign") || params.get("utm_campaign");
    const savedCampaign = localStorage.getItem(STORAGE_KEYS.utmCampaign);
    const initialCampaign = urlCampaign?.trim() || savedCampaign?.trim() || "";
    if (initialCampaign) setCampaignCode(initialCampaign);

    const hasStoredColorHex = Boolean(validHexColor(parsedCar?.colorHex));
    const hasStoredTrimId = Boolean(asTrimmedString(parsedCar?.trimId));
    const needsCatalogLookup = Boolean(asTrimmedString(parsedCar?.slug)) && (!hasStoredColorHex || !hasStoredTrimId);

    loadDealers();
    loadTradeInCredits();
    if (needsCatalogLookup) {
      apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
        .then((data) => setCatalogVehicles(Array.isArray(data?.data) ? data.data : []))
        .catch(() => setCatalogVehicles([]));
    }
  }, []);

  useEffect(() => {
    const sync = () => setVoucherOffer(assignmentFor("voucher_offer"));
    sync();
    window.addEventListener(GROWTH_READY_EVENT, sync);
    window.addEventListener(GROWTH_SESSION_EVENT, sync);
    window.addEventListener("ev-preferences", sync);
    window.addEventListener("ev-reset", sync);
    return () => {
      window.removeEventListener(GROWTH_READY_EVENT, sync);
      window.removeEventListener(GROWTH_SESSION_EVENT, sync);
      window.removeEventListener("ev-preferences", sync);
      window.removeEventListener("ev-reset", sync);
    };
  }, []);

  useEffect(() => {
    if (!voucherOfferGroup || orderSuccess || checkoutState !== "ready") return;
    trackExperimentImpression("voucher_offer", voucherOfferGroup);
  }, [voucherOfferGroup, orderSuccess, checkoutState]);

  async function ensureQuoteId(): Promise<string> {
    if (quoteId) return quoteId;
    throw new Error("Chưa có báo giá hợp lệ. Vui lòng cấu hình xe trước khi thanh toán.");
  }

  async function handleValidateCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponError("Vui lòng nhập mã giảm giá.");
      return;
    }
    const token = localStorage.getItem(STORAGE_KEYS.token);
    if (!token) {
      router.push("/login?next=/checkout");
      return;
    }
    setValidatingCoupon(true);
    setCouponError("");
    try {
      const currentQuoteId = await ensureQuoteId();
      const preview = await apiFetch<CouponPreview>("/marketing/coupons/validate", {
        method: "POST",
        token,
        body: JSON.stringify({ code, quoteId: currentQuoteId }),
      });
      setCouponResult(preview);
      setCouponInput(preview.code);
    } catch (err) {
      setCouponResult(null);
      // A 400 here is almost always the coupon itself (unknown, disabled,
      // expired, over its usage limit or already redeemed by this account).
      setCouponError(
        apiErrorMessageVi(err, {
          400: "Mã giảm giá không hợp lệ, đã hết hạn hoặc không áp dụng cho đơn hàng này.",
        }),
      );
    } finally {
      setValidatingCoupon(false);
    }
  }

  function handleRemoveCoupon() {
    setCouponResult(null);
    setCouponError("");
    setCouponInput("");
  }

  function handleReferralInputChange(value: string) {
    referralValidationSeqRef.current += 1;
    referralValidatedCodeRef.current = "";
    setReferralInput(value.toUpperCase());
    setReferralResult(null);
    setReferralError("");
  }

  /**
   * Advisory public validation only: a validation failure never disables the
   * checkout button. POST /orders remains the authoritative referral check.
   */
  async function handleValidateReferral(codeInput = referralInput, reuseCurrent = false) {
    const code = normalizeReferralInput(codeInput);
    if (!code) {
      referralValidationSeqRef.current += 1;
      referralValidatedCodeRef.current = "";
      setReferralResult(null);
      setReferralError("");
      return;
    }
    if (reuseCurrent) {
      const inFlight = referralValidationFlightRef.current;
      if (inFlight?.code === code) {
        await inFlight.promise;
        return;
      }
      // Blur and submit often fire within the same click. Reusing that just-completed
      // validation avoids spending the endpoint's tight public rate budget twice.
      if (referralValidatedCodeRef.current === code) return;
    }

    const sequence = ++referralValidationSeqRef.current;
    setValidatingReferral(true);
    setReferralError("");
    const promise = (async () => {
      try {
        const result = await apiFetch<ReferralValidationResponse>("/referral/validate", {
          method: "POST",
          body: JSON.stringify({ code }),
          timeoutMs: 5000,
        });
        referralValidatedCodeRef.current = code;
        if (sequence !== referralValidationSeqRef.current) return;
        setReferralResult(result);
        if (!result.valid) setReferralError("Mã giới thiệu không hợp lệ.");
      } catch (err) {
        const serverMessage = apiServerMessage(err);
        if (serverMessage?.startsWith("REFERRAL_")) referralValidatedCodeRef.current = code;
        if (sequence !== referralValidationSeqRef.current) return;
        setReferralResult(null);
        setReferralError(serverMessage?.startsWith("REFERRAL_") ? serverMessage : apiErrorMessageVi(err));
      } finally {
        if (sequence === referralValidationSeqRef.current) setValidatingReferral(false);
      }
    })();
    referralValidationFlightRef.current = { code, promise };
    try {
      await promise;
    } finally {
      if (referralValidationFlightRef.current?.promise === promise) {
        referralValidationFlightRef.current = null;
      }
    }
  }

  async function handleConfirmOrderAndPay() {
    setLoading(true);
    setError("");

    try {
      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        router.push("/login?next=/checkout");
        return;
      }

      // A showroom must be picked from the real GET /dealers list — never a hardcoded id.
      if (!selectedDealerId) {
        setError("Vui lòng chọn Showroom Lạc Việt EV nhận bàn giao xe trước khi xác nhận đặt cọc.");
        return;
      }

      // The money figure must come from the server-side quote/coupon preview; if it
      // is missing we cannot compute anything locally and must block checkout.
      const serverTotal = toBigIntOrNull(couponResult?.grossAmountVnd ?? configuredCar?.totalVnd);
      if (serverTotal == null) {
        setError(
          "Không xác định được giá trị đơn hàng từ báo giá hiện tại. Vui lòng quay lại trang cấu hình xe để tạo báo giá mới rồi thanh toán.",
        );
        return;
      }

      const currentQuoteId = await ensureQuoteId();
      const referralCode = normalizeReferralInput(referralInput);
      if (referralCode) {
        // Public validation is advisory and fail-open; its result never blocks
        // order submission, while POST /orders remains the authoritative check.
        await handleValidateReferral(referralCode, true);
      }

      let orderRes: any;
      try {
        const attemptKey = idempotencyKeyForAttempt(idempotencyKeyRef);
        persistCheckoutAttemptKey(currentQuoteId, attemptKey);
        orderRes = await apiFetch<any>("/orders", {
          headers:journeyHeaders(),
          method: "POST",
          token,
          body: JSON.stringify({
            quoteId: currentQuoteId,
            dealerId: selectedDealerId,
            idempotencyKey: attemptKey,
            ...(couponResult?.code ? { couponCode: couponResult.code } : {}),
            ...(campaignCode.trim() ? { campaignCode: campaignCode.trim() } : {}),
            ...(referralCode ? { referralCode } : {}),
            ...(selectedTradeIn ? { tradeInRequestId: selectedTradeIn.id } : {}),
          }),
        });
      } catch (err) {
        // The order was NOT created — report it as an order-creation failure.
        // Referral and trade-in validation surface the server's exact
        // Vietnamese machine-prefixed message verbatim.
        const serverMessage = apiServerMessage(err);
        if (serverMessage?.startsWith("REFERRAL_") || serverMessage?.startsWith("TRADE_IN_")) {
          setError(serverMessage);
        } else {
          setError(
            "Tạo đơn hàng thất bại. " +
              apiErrorMessageVi(err, {
                400: "Báo giá hoặc mã giảm giá không còn hợp lệ. Vui lòng quay lại trang cấu hình xe để tạo báo giá mới rồi thử lại.",
                409: "Đơn hàng đã được xử lý hoặc trạng thái báo giá đã thay đổi. Vui lòng kiểm tra lại trong mục đơn hàng tại Lạc Việt ID.",
              }),
          );
        }
        return;
      }

      const payment = orderRes.payments?.[0];
      let paymentResult: { orderStatus?: string; alreadyPaid?: boolean } | null = null;
      let paymentErrorMsg = "";
      if (payment) {
        try {
          paymentResult = await apiFetch<{ orderStatus?: string; alreadyPaid?: boolean }>(`/payments/${payment.id}/mock-pay`, {
            method: "POST",
            token,
          });
        } catch (err) {
          // The order WAS created; only the (mock) payment failed. Keep the quote and
          // idempotency key so a retry reuses the same order instead of duplicating it.
          paymentErrorMsg = apiErrorMessageVi(err);
        }
      }

      if (paymentErrorMsg) {
        setOrderSuccess({ ...orderRes, status: orderRes.status, paymentError: paymentErrorMsg });
        return;
      }

      localStorage.removeItem(STORAGE_KEYS.quote);
      clearCheckoutAttemptKey();
      idempotencyKeyRef.current = null;
      setOrderSuccess({
        ...orderRes,
        status: paymentResult?.orderStatus ?? (paymentResult?.alreadyPaid ? "DEPOSIT_PAID" : orderRes.status),
      });
    } catch (err) {
      setError(apiErrorMessageVi(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleRetryMockPayment() {
    const payment = orderSuccess?.payments?.[0];
    if (!payment?.id) return;

    setLoading(true);
    try {
      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        router.push("/login?next=/checkout");
        return;
      }

      const paymentResult = await apiFetch<{ orderStatus?: string; alreadyPaid?: boolean }>(`/payments/${payment.id}/mock-pay`, {
        method: "POST",
        token,
      });
      localStorage.removeItem(STORAGE_KEYS.quote);
      clearCheckoutAttemptKey();
      idempotencyKeyRef.current = null;
      setOrderSuccess((current: any) =>
        current
          ? {
              ...current,
              status: paymentResult.orderStatus ?? (paymentResult.alreadyPaid ? "DEPOSIT_PAID" : current.status),
              paymentError: "",
            }
          : current,
      );
    } catch (err) {
      // The order still exists; only this payment retry failed. Keep the same
      // payment id available so the next retry does not create another order.
      setOrderSuccess((current: any) => (current ? { ...current, paymentError: apiErrorMessageVi(err) } : current));
    } finally {
      setLoading(false);
    }
  }

  // Money only ever comes from the server (coupon preview or the stored quote total);
  // null means "unknown" and renders as an updating state, never a hardcoded price.
  const grossTotal = toBigIntOrNull(couponResult?.grossAmountVnd ?? configuredCar?.totalVnd);
  const discountVnd = toBigIntOrNull(couponResult?.discountVnd) ?? 0n;
  const totalBeforeTradeInCredit =
    toBigIntOrNull(couponResult?.netAmountVnd) ?? (grossTotal != null ? grossTotal - discountVnd : null);
  const tradeInCredits = eligibleTradeInCredits(tradeInRequests);
  const selectedTradeIn = tradeInCredits.find((request) => request.id === selectedTradeInId) ?? null;
  const tradeInApplication =
    totalBeforeTradeInCredit !== null ? applyTradeInCreditVnd(totalBeforeTradeInCredit, selectedTradeIn?.creditVnd) : null;
  const tradeInCreditExceedsOrder = Boolean(selectedTradeIn && tradeInApplication?.exceedsOrder);
  const netTotal = tradeInApplication?.totalAfterCreditVnd ?? totalBeforeTradeInCredit;
  const depositAmount = toBigIntOrNull(orderSuccess?.depositVnd) ?? tradeInApplication?.depositVnd ?? null;
  const orderTradeInCreditVnd = orderSuccess ? toBigIntOrNull(orderSuccess.tradeInCreditVnd) : null;
  const carSlug = asTrimmedString(configuredCar?.slug) ?? "";
  const fallbackName = asTrimmedString(configuredCar?.vehicleName) ?? "Xe điện Lạc Việt";
  const carName = carSlug ? getDisplayVehicleName(carSlug, fallbackName) : fallbackName;
  const trimName = asTrimmedString(configuredCar?.trimName) ?? "Tiêu chuẩn";
  const colorName = getDisplayColorName(asTrimmedString(configuredCar?.colorName));
  const storedColorHex = validHexColor(configuredCar?.colorHex);
  const storedTrimId = asTrimmedString(configuredCar?.trimId) ?? "";
  // Quotes stored before colorHex/trimId were added still carry slug/trim/color
  // names; resolve those presentation details from the public catalog instead
  // of guessing a paint color client-side.
  const catalogVehicle = carSlug ? catalogVehicles.find((item) => item.slug === carSlug) : null;
  const catalogTrim =
    catalogVehicle?.trims.find((item) => item.id === storedTrimId) ??
    catalogVehicle?.trims.find((item) => item.name === trimName) ??
    null;
  const catalogColor =
    catalogTrim?.colors.find((item) => storedColorHex !== null && item.hex === storedColorHex) ??
    catalogTrim?.colors.find(
      (item) => item.name === configuredCar?.colorName || getDisplayColorName(item.name) === colorName,
    ) ??
    null;
  const colorHex = storedColorHex ?? validHexColor(catalogColor?.hex);
  const changeTrimId = storedTrimId || catalogTrim?.id || "";
  const changeConfigurationParams = new URLSearchParams();
  if (carSlug) changeConfigurationParams.set("model", carSlug);
  if (changeTrimId) changeConfigurationParams.set("trimId", changeTrimId);
  const changeConfigurationQuery = changeConfigurationParams.toString();
  const changeConfigurationHref = `/configurator${changeConfigurationQuery ? `?${changeConfigurationQuery}` : ""}`;
  const rentalPlanName = asTrimmedString(configuredCar?.batteryRentalPlanName);
  const rentalMonthlyFeeVnd = toBigIntOrNull(configuredCar?.batteryRentalMonthlyFeeVnd);
  const rentalDeductedVnd = toBigIntOrNull(configuredCar?.batteryRentalDeductedVnd);
  const rentalActive =
    configuredCar?.batteryMode === "RENTAL" &&
    rentalPlanName !== null &&
    rentalMonthlyFeeVnd !== null &&
    rentalDeductedVnd !== null;
  const grossBeforeBatteryDeduction =
    rentalActive && grossTotal !== null && rentalDeductedVnd !== null ? grossTotal + rentalDeductedVnd : null;
  const storedRegistrationFee = toBigIntOrNull(configuredCar?.registrationFeeVnd);
  const storedPlateFee = toBigIntOrNull(configuredCar?.plateFeeVnd);
  const storedOtherFees = toBigIntOrNull(configuredCar?.otherFeesVnd);
  const storedPromotionDiscount = toBigIntOrNull(configuredCar?.promotionDiscountVnd);
  const hasStoredFeeBreakdown =
    storedRegistrationFee !== null && storedPlateFee !== null && storedOtherFees !== null;
  const rentalFeeNote = rentalActive ? (
    <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-3.5 text-xs leading-relaxed text-slate-700">
      <strong className="font-semibold text-slate-950">
        Phí thuê pin: {formatVND(rentalMonthlyFeeVnd)}/tháng
      </strong>{" "}
      — thanh toán hàng tháng, không tính trong giá xe
    </div>
  ) : null;

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          BẢO MẬT &amp; XÁC NHẬN ĐƠN HÀNG
        </span>
        <h1 className="font-display text-3xl sm:text-4xl font-medium text-slate-950 tracking-tight">
          Thanh Toán Đặt Cọc Xe Lạc Việt EV Trực Tuyến
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Xác nhận thông tin đặt cọc và giữ chỗ ưu tiên bàn giao xe tại Showroom chính hãng.
        </p>
      </div>

      <MarketingBannerStrip placement="CHECKOUT" heading="Ưu đãi tại bước thanh toán" variant="inline" showSkeleton={false} />

      {checkoutState === "loading" ? (
        <div className="max-w-3xl mx-auto rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm">
          <Loader2 className="w-8 h-8 animate-spin text-[#0066CC] mx-auto mb-4" />
          <p className="text-sm font-medium text-slate-600">Đang tải báo giá của bạn...</p>
        </div>
      ) : checkoutState === "missing" && !orderSuccess ? (
        <div className="max-w-3xl mx-auto rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm space-y-5">
          <h2 className="font-display text-2xl font-medium text-slate-950">Chưa có báo giá để thanh toán</h2>
          <p className="text-sm text-slate-600">
            Vui lòng chọn mẫu xe, phiên bản và màu ngoại thất trước. Hệ thống sẽ không tự tạo đơn cho một chiếc xe bạn chưa chọn.
          </p>
          <Link href="/configurator" className="inline-flex bg-[#0066CC] hover:bg-slate-950 text-white text-xs font-semibold px-7 py-3.5 rounded-full transition-all shadow">
            Cấu hình xe của bạn →
          </Link>
        </div>
      ) : orderSuccess ? (
        <div className={`max-w-3xl mx-auto bg-white rounded-3xl border-2 p-8 sm:p-12 shadow-2xl text-center space-y-6 ${orderSuccess.paymentError ? "border-amber-400" : "border-emerald-500"}`}>
          <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto shadow-inner ${orderSuccess.paymentError ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"}`}>
            {orderSuccess.paymentError ? <AlertTriangle className="w-11 h-11" /> : <CheckCircle2 className="w-11 h-11" />}
          </div>

          <div>
            <span className={`text-xs font-bold uppercase tracking-widest block mb-1 ${orderSuccess.paymentError ? "text-amber-700" : "text-emerald-700"}`}>
              {orderSuccess.paymentError ? "ĐƠN HÀNG ĐÃ ĐƯỢC TẠO — CHƯA HOÀN TẤT THANH TOÁN CỌC" : "GIAO DỊCH ĐẶT CỌC THÀNH CÔNG"}
            </span>
            <h2 className="font-display text-3xl font-medium text-slate-950">
              {orderSuccess.paymentError ? `Đơn hàng ${carName} đã được tạo` : `Chúc mừng bạn đã đặt cọc ${carName}!`}
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              Hệ thống Lạc Việt EV đã ghi nhận đơn hàng và kích hoạt gói ưu đãi chuyển đổi xanh cho quý khách.
            </p>
          </div>

          {orderSuccess.paymentError && (
            <div role="alert" className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 text-left">
              Đơn hàng đã được tạo thành công (mã <strong className="font-mono">{orderSuccess.id}</strong>, trạng thái:{" "}
              <strong>{ORDER_STATUS_LABEL[orderSuccess.status] ?? "Đang xử lý"}</strong>) nhưng thanh toán cọc
              chưa hoàn tất: {orderSuccess.paymentError} Thử lại hoặc liên hệ showroom nhận xe để được hỗ trợ hoàn tất đặt cọc.
              <div className="mt-3 flex flex-wrap gap-2">
                {orderSuccess.payments?.[0]?.id && (
                  <button
                    type="button"
                    onClick={handleRetryMockPayment}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-full bg-slate-950 px-4 py-2 font-semibold text-white disabled:opacity-50"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Đang thử lại...
                      </>
                    ) : (
                      "Thử thanh toán lại"
                    )}
                  </button>
                )}
                <Link href="/dealers" className="inline-flex items-center rounded-full border border-amber-300 px-4 py-2 font-semibold text-amber-900">
                  Xem thông tin showroom
                </Link>
              </div>
            </div>
          )}

          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-6 text-left space-y-3 text-xs sm:text-sm">
            <div className="flex flex-wrap justify-between gap-x-3 border-b border-slate-200 pb-2">
              <span className="text-slate-500">Mã đơn hàng:</span>
              <strong className="text-[#0066CC] font-mono font-bold text-base break-all">{orderSuccess.id}</strong>
            </div>

            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Dòng xe:</span>
              <strong className="text-slate-800">
                {carName} — {trimName} ({colorName})
              </strong>
            </div>

            {rentalActive && (
              <>
                <div className="flex justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-500">Hình thức pin:</span>
                  <strong className="text-slate-800">Thuê pin — {rentalPlanName}</strong>
                </div>
                <div className="flex justify-between border-b border-slate-200 pb-2 text-[#0066CC]">
                  <span>Trừ giá pin (thuê pin, đã áp dụng):</span>
                  <strong>-{formatVND(rentalDeductedVnd)}</strong>
                </div>
              </>
            )}

            {(toBigIntOrNull(orderSuccess.discountVnd ?? discountVnd) ?? 0n) > 0n && (
              <div className="flex justify-between border-b border-slate-200 pb-2 text-emerald-700">
                <span>Ưu đãi mã giảm giá ({couponResult?.code}):</span>
                <strong>-{formatVND(orderSuccess.discountVnd ?? discountVnd)}</strong>
              </div>
            )}

            {orderTradeInCreditVnd !== null && orderTradeInCreditVnd > 0n && (
              <div className="flex justify-between border-b border-slate-200 pb-2 text-emerald-700">
                <span>Giá trị xe cũ đã trừ:</span>
                <strong>-{formatVND(orderTradeInCreditVnd)}</strong>
              </div>
            )}

            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">{orderSuccess.paymentError ? "Số tiền cọc cần thanh toán:" : "Số tiền đặt cọc đã thanh toán:"}</span>
              <strong className={`font-extrabold text-base ${orderSuccess.paymentError ? "text-amber-700" : "text-emerald-700"}`}>{depositAmount != null ? formatVND(depositAmount) : "Đang cập nhật..."}</strong>
            </div>

            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Showroom nhận xe:</span>
              <strong className="text-slate-800">
                {dealers.find((d) => d.id === selectedDealerId)?.name || "Showroom Lạc Việt EV"}
              </strong>
            </div>

            <div className="flex justify-between pt-1">
              <span className="text-slate-500">Trạng thái đơn hàng:</span>
              <span className={`px-2.5 py-0.5 rounded-full font-bold text-xs uppercase ${orderSuccess.paymentError ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                {ORDER_STATUS_LABEL[orderSuccess.status] ?? "Đang xử lý"}
              </span>
            </div>
          </div>

          {rentalFeeNote}

          <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-slate-700 text-left flex items-start gap-3">
            <Mail className="w-5 h-5 text-[#0066CC] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#0066CC] block mb-0.5">
                {orderSuccess.paymentError ? "Đơn hàng đã được lưu trong Lạc Việt ID:" : "Xác nhận đơn hàng qua Lạc Việt ID:"}
              </strong>
              {orderSuccess.paymentError
                ? "Đơn hàng đang chờ thanh toán cọc. Sau khi thanh toán thành công, xác nhận đơn hàng sẽ được cập nhật trong Lạc Việt ID."
                : "Đơn hàng đã được lưu trong cổng khách hàng Lạc Việt ID. Chuyên viên tư vấn sẽ liên hệ trong vòng 24h để xác nhận thông tin bàn giao."}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
            <Link
              href="/me"
              className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-7 py-3.5 rounded-full transition-all shadow"
            >
              Xem đơn hàng tại Lạc Việt ID →
            </Link>

            <Link
              href={`/test-drive?model=${carSlug}`}
              className="border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold px-6 py-3.5 rounded-full transition-all"
            >
              Đăng ký lái thử xe này
            </Link>

            <Link href="/" className="text-slate-500 hover:text-slate-800 text-xs font-semibold px-4 py-3.5 transition-colors">
              Về trang chủ
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-7 space-y-8">
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 space-y-4">
              <h2 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                  1
                </span>
                Showroom Lạc Việt EV tiếp nhận bàn giao
              </h2>

              <div className="space-y-3">
                {dealersError ? (
                  <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                    <p className="font-semibold">Không tải được danh sách showroom, vui lòng thử lại.</p>
                    <button
                      type="button"
                      onClick={loadDealers}
                      className="px-4 py-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : dealers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">Hiện chưa có showroom nào khả dụng. Vui lòng thử lại sau.</p>
                ) : (
                dealers.map((d) => (
                  <label
                    key={d.id}
                    className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition-all ${
                      selectedDealerId === d.id ? "border-[#0066CC] bg-blue-50/40" : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="dealer"
                      checked={selectedDealerId === d.id}
                      onChange={() => setSelectedDealerId(d.id)}
                      className="mt-0.5 text-[#0066CC] focus:ring-[#0066CC] accent-[#0066CC]"
                    />
                    <div className="text-xs">
                      <strong className="block text-slate-900 font-bold">{d.name}</strong>
                      <span className="text-slate-500 block mt-0.5">{d.address}</span>
                      <span className="text-slate-500 mt-1 block">Hotline: {d.phone}</span>
                    </div>
                  </label>
                ))
                )}
              </div>
            </div>

            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 space-y-4">
              <h2 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                  2
                </span>
                Xác nhận đặt cọc
              </h2>

              <div className="flex items-center gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50">
                <QrCode className="w-6 h-6 text-[#0066CC] shrink-0" />
                <span className="text-xs font-bold text-slate-900">Thanh toán mô phỏng</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-lg sticky top-24 space-y-5">
              <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
                TÓM TẮT ĐƠN ĐẶT CỌC
              </span>

              <div className="flex items-center gap-4 pb-4 border-b border-slate-100">
                <img
                  src={getCarImage(carSlug)}
                  alt={carName}
                  className="w-24 h-16 object-contain bg-white rounded-xl p-1 border border-slate-200"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-medium text-slate-950">{carName}</h2>
                  <span className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                    <span>
                      {trimName} • Màu {colorName}
                    </span>
                    {colorHex ? (
                      <span
                        aria-hidden="true"
                        className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-slate-300"
                        style={{ backgroundColor: colorHex }}
                      />
                    ) : null}
                  </span>
                  {rentalActive && (
                    <span className="mt-1 inline-flex w-fit rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0066CC] ring-1 ring-blue-100">
                      Thuê pin • {rentalPlanName}
                    </span>
                  )}
                  <Link href={changeConfigurationHref} className="mt-1 inline-flex min-h-6 items-center text-xs font-semibold text-[#0066CC] hover:text-slate-950">
                    Đổi cấu hình
                  </Link>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Mã giảm giá</span>
                </div>
                {voucherOfferGroup === "variant" ? (
                  <button
                    type="button"
                    onClick={() => {
                      trackExperimentClick("voucher_offer", voucherOffer.group);
                      couponInputRef.current?.focus();
                    }}
                    className="inline-flex min-h-11 items-center py-1 text-left text-[11px] font-semibold text-[#0066CC] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                  >
                    Có mã giảm giá? Nhập mã để áp dụng
                  </button>
                ) : null}
                <div className="flex gap-2">
                  <input
                    ref={couponInputRef}
                    type="text"
                    aria-label="Mã giảm giá"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleValidateCoupon();
                      }
                    }}
                    placeholder="Nhập mã giảm giá..."
                    disabled={Boolean(couponResult)}
                    className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:bg-slate-100"
                  />
                  {couponResult ? (
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="px-3 py-2 rounded-xl text-xs font-semibold border border-red-200 text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      Bỏ mã
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleValidateCoupon()}
                      disabled={validatingCoupon}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-950 hover:bg-[#0066CC] text-white transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {validatingCoupon ? "Kiểm tra..." : "Áp dụng"}
                    </button>
                  )}
                </div>
                {couponError && <p className="text-[11px] text-red-700">{couponError}</p>}
                {couponResult && (
                  <p className="text-[11px] text-emerald-700 font-semibold">
                    ✓ Đã áp dụng {couponResult.code} ({couponResult.name}): giảm {formatVND(couponResult.discountVnd)}
                  </p>
                )}
                {campaignCode && (
                  <div className="flex items-center justify-between pt-1 text-[11px] text-[#0066CC]">
                    <span>
                      Chiến dịch áp dụng: <strong className="font-mono">{campaignCode}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCampaignCode("");
                        localStorage.removeItem(STORAGE_KEYS.utmCampaign);
                      }}
                      className="text-slate-500 hover:text-slate-700 underline cursor-pointer"
                    >
                      Xóa
                    </button>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Mã giới thiệu (không bắt buộc)</span>
                  {validatingReferral && <span className="text-[10px] text-slate-500">Đang kiểm tra...</span>}
                </div>
                <input
                  type="text"
                  aria-label="Mã giới thiệu"
                  value={referralInput}
                  onChange={(e) => handleReferralInputChange(e.target.value)}
                  onBlur={() => void handleValidateReferral()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleValidateReferral();
                    }
                  }}
                  placeholder="LV-XXXXXX"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={loading}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 disabled:bg-slate-100"
                />
                {referralResult?.valid && referralResult.referrerDisplayName && (
                  <p aria-live="polite" className="text-[11px] text-emerald-700 font-semibold">
                    ✓ Mã giới thiệu của {referralResult.referrerDisplayName}
                  </p>
                )}
                {referralError && <p role="alert" className="text-[11px] text-red-700">{referralError}</p>}
              </div>

              {(tradeInLoadState === "loading" || tradeInLoadState === "ready" || tradeInLoadState === "error") && (
                <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">Áp dụng giá trị xe cũ</span>
                    {tradeInLoadState === "loading" && <span className="text-[10px] text-slate-500">Đang tải...</span>}
                  </div>
                  {tradeInLoadState === "error" ? (
                    <div className="flex items-center justify-between gap-3 text-[11px] text-red-700">
                      <span>Không tải được giá trị xe cũ.</span>
                      <button type="button" onClick={loadTradeInCredits} className="font-semibold text-[#0066CC] underline cursor-pointer">
                        Thử lại
                      </button>
                    </div>
                  ) : tradeInCredits.length > 0 ? (
                    <div className="space-y-2" role="radiogroup" aria-label="Áp dụng giá trị xe cũ">
                      <label className="flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 text-xs text-slate-600 cursor-pointer">
                        <input
                          type="radio"
                          name="trade-in-credit"
                          checked={selectedTradeInId === ""}
                          onChange={() => setSelectedTradeInId("")}
                          disabled={loading}
                          className="accent-[#0066CC]"
                        />
                        Không áp dụng
                      </label>
                      {tradeInCredits.map((request) => (
                        <label
                          key={request.id}
                          className={`flex min-h-11 items-start gap-3 rounded-xl border p-2.5 text-xs cursor-pointer ${
                            selectedTradeInId === request.id ? "border-[#0066CC] bg-blue-50/60" : "border-slate-200 bg-white"
                          }`}
                        >
                          <input
                            type="radio"
                            name="trade-in-credit"
                            checked={selectedTradeInId === request.id}
                            onChange={() => setSelectedTradeInId(request.id)}
                            disabled={loading}
                            className="mt-0.5 accent-[#0066CC]"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold text-slate-800">
                              {request.brand ?? "Xe cũ"} {request.model ?? ""} {request.year ?? ""}
                            </span>
                            <span className="mt-0.5 block font-bold text-emerald-700">-{formatVND(request.creditVnd)}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600">
                      Chưa có định giá xe cũ nào.{" "}
                      <Link href="/trade-in" className="font-semibold text-[#0066CC] underline">
                        Định giá xe cũ để trừ vào đơn
                      </Link>
                    </p>
                  )}
                  {tradeInCreditExceedsOrder && (
                    <p role="alert" className="text-[11px] text-red-700">
                      Giá trị xe cũ không được vượt quá tổng giá trị đơn hàng sau ưu đãi.
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2 text-xs text-slate-600">
                {rentalActive && grossBeforeBatteryDeduction !== null && (
                  <>
                    <div className="flex justify-between">
                      <span>Giá lăn bánh trước khi trừ pin:</span>
                      <strong className="text-slate-800">{formatVND(grossBeforeBatteryDeduction)}</strong>
                    </div>
                    <div className="flex justify-between text-[#0066CC]">
                      <span>Trừ giá pin (thuê pin):</span>
                      <strong>-{formatVND(rentalDeductedVnd)}</strong>
                    </div>
                  </>
                )}

                <div className="flex justify-between">
                  <span>{rentalActive ? "Giá trị cấu hình & lăn bánh sau khi trừ pin:" : "Giá trị cấu hình & lăn bánh dự kiến:"}</span>
                  <strong className="text-slate-800">{grossTotal != null ? formatVND(grossTotal) : "Đang cập nhật..."}</strong>
                </div>

                {discountVnd > 0n && (
                  <>
                    <div className="flex justify-between text-emerald-700">
                      <span>Giảm giá:</span>
                      <strong>-{formatVND(discountVnd)}</strong>
                    </div>
                    {grossTotal !== null && (
                      <div className="flex justify-between font-semibold text-slate-800">
                        <span>Tổng đơn sau giảm giá:</span>
                        <strong>{formatVND(grossTotal > discountVnd ? grossTotal - discountVnd : 0n)}</strong>
                      </div>
                    )}
                  </>
                )}

                {selectedTradeIn && !tradeInCreditExceedsOrder && tradeInApplication && tradeInApplication.creditVnd > 0n && (
                  <>
                    <div className="flex justify-between text-emerald-700">
                      <span>Giá trị xe cũ trừ vào đơn:</span>
                      <strong>-{formatVND(tradeInApplication.creditVnd)}</strong>
                    </div>
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>Tổng đơn sau xe cũ:</span>
                      <strong>{netTotal !== null ? formatVND(netTotal) : "Đang cập nhật..."}</strong>
                    </div>
                  </>
                )}

                {hasStoredFeeBreakdown ? (
                  <>
                    {storedPromotionDiscount !== null && storedPromotionDiscount > 0n && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Ưu đãi giá xe đã áp dụng:</span>
                        <strong>-{formatVND(storedPromotionDiscount)}</strong>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>Lệ phí trước bạ:</span>
                      <strong className={storedRegistrationFee === 0n ? "text-emerald-700" : "text-slate-800"}>
                        {formatVND(storedRegistrationFee)}
                        {storedRegistrationFee === 0n ? " (Miễn theo quy định)" : ""}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Lệ phí cấp biển số:</span>
                      <strong className="text-slate-800">{formatVND(storedPlateFee)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Phí bảo trì đường bộ, đăng kiểm &amp; TNDS:</span>
                      <strong className="text-slate-800">{formatVND(storedOtherFees)}</strong>
                    </div>
                    <span className="block text-[10px] text-slate-500">
                      Các khoản trên đã bao gồm trong tổng giá trị báo giá dự kiến và được khóa theo snapshot báo giá.
                    </span>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span>Lệ phí trước bạ, biển số &amp; phí bắt buộc:</span>
                    <strong className="text-slate-700">Đã bao gồm trong báo giá</strong>
                  </div>
                )}

                <div className="flex justify-between">
                  <span>Bảo hành chính hãng:</span>
                  <strong className="text-slate-800">10 Năm</strong>
                </div>

                <div className="flex justify-between">
                  <span>Ưu đãi sạc pin VIETCHARGE:</span>
                  <strong className="text-emerald-700">Miễn phí theo chính sách</strong>
                </div>
              </div>

              {rentalFeeNote}

              <div className="p-5 rounded-2xl bg-[#0B0B0C] text-[#F5F3EE]">
                <span className="text-[10px] text-[#C9C5BD] font-semibold uppercase tracking-[0.18em] block">
                  SỐ TIỀN ĐẶT CỌC (10% GIÁ TRỊ ĐƠN):
                </span>
                <div className="font-display text-3xl font-medium mt-1 text-white">{depositAmount != null ? formatVND(depositAmount) : "Đang cập nhật..."}</div>
                <span className="text-[11px] text-[#C9C5BD]/80 mt-1 block">
                  Khoản tiền cọc sẽ được cấn trừ trực tiếp khi nhận xe
                </span>
              </div>

              {error && (
                <p role="alert" className="text-xs text-red-700 bg-red-50 p-3 rounded-xl border border-red-200">{error}</p>
              )}

              <p className="text-center text-[11px] text-slate-500">
                Thanh toán mô phỏng cho mục đích trải nghiệm — không trừ tiền thật.
              </p>

              <button
                type="button"
                onClick={handleConfirmOrderAndPay}
                disabled={loading || tradeInCreditExceedsOrder}
                className="w-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-sm font-semibold py-4 rounded-full shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang xử lý đặt cọc...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Xác nhận đặt cọc</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
