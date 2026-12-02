"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CreditCard, Loader2, Lock, Mail, QrCode, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { idempotencyKeyForAttempt } from "@/lib/idempotency";
import { getCarImage, getDisplayVehicleName } from "@/lib/car-assets";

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

const toVnd = (val: string | number | bigint) => `${Number(val).toLocaleString("vi-VN")} ₫`;

export default function Checkout() {
  const router = useRouter();
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [selectedDealerId, setSelectedDealerId] = useState("dealer-hcm");
  const [paymentMethod, setPaymentMethod] = useState<"VNPAY" | "ATM" | "CARD">("VNPAY");

  const [quoteId, setQuoteId] = useState("");
  const [configuredCar, setConfiguredCar] = useState<any>(null);

  const [couponInput, setCouponInput] = useState("");
  const [couponResult, setCouponResult] = useState<CouponPreview | null>(null);
  const [couponError, setCouponError] = useState("");
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [campaignCode, setCampaignCode] = useState("");

  const [loading, setLoading] = useState(false);
  // One key per checkout attempt: a retry after a network error must return the
  // already-created order instead of placing a duplicate.
  const idempotencyKeyRef = useRef<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const savedQuote = localStorage.getItem("autonova_quote");
    if (savedQuote) setQuoteId(savedQuote);

    const savedCar = localStorage.getItem("autonova_configured_car");
    if (savedCar) {
      try {
        setConfiguredCar(JSON.parse(savedCar));
      } catch {
        setConfiguredCar(null);
      }
    }

    const params = new URLSearchParams(window.location.search);
    const urlCampaign = params.get("campaign") || params.get("utm_campaign");
    const savedCampaign = localStorage.getItem("autonova_utm_campaign");
    const initialCampaign = urlCampaign?.trim() || savedCampaign?.trim() || "";
    if (initialCampaign) setCampaignCode(initialCampaign);

    apiFetch<Dealer[]>("/dealers")
      .then((data) => {
        setDealers(data);
        if (data.length > 0) setSelectedDealerId(data[0].id);
      })
      .catch(() => {});
  }, []);

  async function ensureQuoteId(token: string): Promise<string> {
    if (quoteId) return quoteId;
    const vehicles = await apiFetch<{ data: any[] }>("/vehicles?limit=12");
    const firstCar = vehicles.data.find((v) => v.slug === "vf-7") || vehicles.data[0];
    const defaultTrim = firstCar?.trims?.[0];
    if (!defaultTrim?.id) throw new Error("Không tìm thấy cấu hình xe mặc định để tạo báo giá.");
    const q = await apiFetch<{ id: string; totalVnd: string }>("/quotes", {
      method: "POST",
      token,
      body: JSON.stringify({ trimId: defaultTrim.id, province: "Ho Chi Minh" }),
    });
    setQuoteId(q.id);
    localStorage.setItem("autonova_quote", q.id);
    if (!configuredCar && firstCar) {
      const carInfo = {
        vehicleName: getDisplayVehicleName(firstCar.slug, firstCar.name),
        trimName: defaultTrim.name,
        colorName: defaultTrim.colors?.[0]?.name || "Mặc định",
        totalVnd: q.totalVnd,
        depositVnd: String((BigInt(q.totalVnd) * 10n) / 100n),
        slug: firstCar.slug,
      };
      setConfiguredCar(carInfo);
      localStorage.setItem("autonova_configured_car", JSON.stringify(carInfo));
    }
    return q.id;
  }

  async function handleValidateCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (!code) {
      setCouponError("Vui lòng nhập mã ưu đãi.");
      return;
    }
    const token = localStorage.getItem("autonova_token");
    if (!token) {
      router.push("/login?next=/checkout");
      return;
    }
    setValidatingCoupon(true);
    setCouponError("");
    try {
      const currentQuoteId = await ensureQuoteId(token);
      const preview = await apiFetch<CouponPreview>("/marketing/coupons/validate", {
        method: "POST",
        token,
        body: JSON.stringify({ code, quoteId: currentQuoteId }),
      });
      setCouponResult(preview);
      setCouponInput(preview.code);
    } catch (err) {
      setCouponResult(null);
      setCouponError(err instanceof Error ? err.message : String(err));
    } finally {
      setValidatingCoupon(false);
    }
  }

  function handleRemoveCoupon() {
    setCouponResult(null);
    setCouponError("");
    setCouponInput("");
  }

  async function handleConfirmOrderAndPay() {
    setLoading(true);
    setError("");

    try {
      const token = localStorage.getItem("autonova_token");
      if (!token) {
        router.push("/login?next=/checkout");
        return;
      }

      const currentQuoteId = await ensureQuoteId(token);

      const orderRes = await apiFetch<any>("/orders", {
        method: "POST",
        token,
        body: JSON.stringify({
          quoteId: currentQuoteId,
          dealerId: selectedDealerId || "dealer-hcm",
          idempotencyKey: idempotencyKeyForAttempt(idempotencyKeyRef),
          ...(couponResult?.code ? { couponCode: couponResult.code } : {}),
          ...(campaignCode.trim() ? { campaignCode: campaignCode.trim() } : {}),
        }),
      });

      const payment = orderRes.payments?.[0];
      let paymentResult: { orderStatus?: string } | null = null;
      if (payment) {
        paymentResult = await apiFetch<{ orderStatus?: string }>(`/payments/${payment.id}/mock-pay`, {
          method: "POST",
          token,
        });
      }

      localStorage.removeItem("autonova_quote");
      idempotencyKeyRef.current = null;
      setOrderSuccess({ ...orderRes, status: paymentResult?.orderStatus ?? orderRes.status });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  const grossTotal = couponResult?.grossAmountVnd
    ? BigInt(couponResult.grossAmountVnd)
    : configuredCar?.totalVnd
      ? BigInt(configuredCar.totalVnd)
      : 850_000_000n;
  const discountVnd = couponResult?.discountVnd ? BigInt(couponResult.discountVnd) : 0n;
  const netTotal = couponResult?.netAmountVnd ? BigInt(couponResult.netAmountVnd) : grossTotal - discountVnd;
  const depositAmount =
    orderSuccess?.depositVnd != null ? BigInt(orderSuccess.depositVnd) : (netTotal * 10n) / 100n;
  const carSlug = configuredCar?.slug || "vf-7";
  const carName = getDisplayVehicleName(carSlug, configuredCar?.vehicleName || "Lạc Việt LV-Sport GT");
  const trimName = configuredCar?.trimName || "Tiêu chuẩn";
  const colorName = configuredCar?.colorName || "Đỏ Đua Rosso";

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
          Xác nhận thông tin hợp đồng điện tử và giữ chỗ ưu tiên bàn giao xe tại Showroom chính hãng.
        </p>
      </div>

      {orderSuccess ? (
        <div className="max-w-3xl mx-auto bg-white rounded-3xl border-2 border-emerald-500 p-8 sm:p-12 shadow-2xl text-center space-y-6">
          <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
            <CheckCircle2 className="w-11 h-11" />
          </div>

          <div>
            <span className="text-xs font-bold text-emerald-600 uppercase tracking-widest block mb-1">
              GIAO DỊCH ĐẶT CỌC THÀNH CÔNG
            </span>
            <h2 className="font-display text-3xl font-medium text-slate-950">
              Chúc mừng bạn đã đặt cọc {carName}!
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              Hệ thống Lạc Việt EV đã ghi nhận đơn hàng và kích hoạt gói ưu đãi chuyển đổi xanh cho quý khách.
            </p>
          </div>

          <div className="bg-slate-50 rounded-2xl border border-slate-200 p-6 text-left space-y-3 text-xs sm:text-sm">
            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Mã đơn hàng:</span>
              <strong className="text-[#0066CC] font-mono font-bold text-base">{orderSuccess.id}</strong>
            </div>

            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Dòng xe:</span>
              <strong className="text-slate-800">
                {carName} — {trimName} ({colorName})
              </strong>
            </div>

            {BigInt(orderSuccess.discountVnd ?? discountVnd) > 0n && (
              <div className="flex justify-between border-b border-slate-200 pb-2 text-emerald-700">
                <span>Ưu đãi mã giảm giá ({couponResult?.code}):</span>
                <strong>-{toVnd(orderSuccess.discountVnd ?? discountVnd)}</strong>
              </div>
            )}

            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Số tiền đặt cọc đã thanh toán:</span>
              <strong className="text-emerald-600 font-extrabold text-base">{toVnd(depositAmount)}</strong>
            </div>

            <div className="flex justify-between border-b border-slate-200 pb-2">
              <span className="text-slate-500">Showroom nhận xe:</span>
              <strong className="text-slate-800">
                {dealers.find((d) => d.id === selectedDealerId)?.name || "Showroom Lạc Việt EV"}
              </strong>
            </div>

            <div className="flex justify-between pt-1">
              <span className="text-slate-500">Trạng thái đơn hàng:</span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs uppercase">
                {orderSuccess.status} (Ưu tiên bàn giao)
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-slate-700 text-left flex items-start gap-3">
            <Mail className="w-5 h-5 text-[#0066CC] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#0066CC] block mb-0.5">Xác nhận đơn hàng qua Lạc Việt ID:</strong>
              Biên lai thanh toán và dự thảo hợp đồng mua bán xe điện đã được lưu trong cổng khách hàng. Chuyên viên tư vấn sẽ liên hệ trong vòng 24h để hoàn tất thủ tục bàn giao.
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
            <Link
              href="/me"
              className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-7 py-3.5 rounded-full transition-all shadow"
            >
              Xem hợp đồng tại Lạc Việt ID →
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
              <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                  1
                </span>
                Showroom Lạc Việt EV tiếp nhận bàn giao
              </h3>

              <div className="space-y-3">
                {dealers.map((d) => (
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
                      <span className="text-slate-400 mt-1 block">Hotline: {d.phone}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 space-y-4">
              <h3 className="text-sm font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-slate-950 text-white text-xs flex items-center justify-center">
                  2
                </span>
                Phương thức thanh toán tiền cọc
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentMethod("VNPAY")}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    paymentMethod === "VNPAY"
                      ? "border-[#0066CC] bg-blue-50/50 shadow-sm font-bold"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <QrCode className="w-6 h-6 text-[#0066CC] mb-2" />
                  <span className="text-xs font-bold text-slate-900 block">VNPAY / VietQR</span>
                  <span className="text-[10px] text-slate-500 block">Quét mã QR từ 40+ app ngân hàng</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod("ATM")}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    paymentMethod === "ATM"
                      ? "border-[#0066CC] bg-blue-50/50 shadow-sm font-bold"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <CreditCard className="w-6 h-6 text-[#0066CC] mb-2" />
                  <span className="text-xs font-bold text-slate-900 block">Thẻ ATM nội địa</span>
                  <span className="text-[10px] text-slate-500 block">Internet Banking Napas</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPaymentMethod("CARD")}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    paymentMethod === "CARD"
                      ? "border-[#0066CC] bg-blue-50/50 shadow-sm font-bold"
                      : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <Wallet className="w-6 h-6 text-[#0066CC] mb-2" />
                  <span className="text-xs font-bold text-slate-900 block">Visa / Mastercard</span>
                  <span className="text-[10px] text-slate-500 block">Thẻ tín dụng / ghi nợ quốc tế</span>
                </button>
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
                <div>
                  <h3 className="font-display text-xl font-medium text-slate-950">{carName}</h3>
                  <span className="text-xs text-slate-500 block">
                    {trimName} • Màu {colorName}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-[#FAFAFA] border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">Mã ưu đãi / Coupon</span>
                  <span className="text-[10px] text-slate-400">Gợi ý: WELCOME500, TET5PERCENT</span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleValidateCoupon();
                      }
                    }}
                    placeholder="Nhập mã ưu đãi..."
                    disabled={Boolean(couponResult)}
                    className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold uppercase focus:border-[#0066CC] outline-none disabled:bg-slate-100"
                  />
                  {couponResult ? (
                    <button
                      type="button"
                      onClick={handleRemoveCoupon}
                      className="px-3 py-2 rounded-xl text-xs font-semibold border border-red-200 text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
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
                {couponError && <p className="text-[11px] text-red-600">{couponError}</p>}
                {couponResult && (
                  <p className="text-[11px] text-emerald-700 font-semibold">
                    ✓ Đã áp dụng {couponResult.code} ({couponResult.name}): giảm {toVnd(couponResult.discountVnd)}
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
                        localStorage.removeItem("autonova_utm_campaign");
                      }}
                      className="text-slate-400 hover:text-slate-700 underline cursor-pointer"
                    >
                      Xóa
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Giá trị cấu hình &amp; lăn bánh dự kiến:</span>
                  <strong className="text-slate-800">{toVnd(grossTotal)}</strong>
                </div>

                {discountVnd > 0n && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Giảm giá mã ưu đãi:</span>
                    <strong>-{toVnd(discountVnd)}</strong>
                  </div>
                )}

                <div className="flex justify-between">
                  <span>Lệ phí trước bạ xe điện:</span>
                  <strong className="text-emerald-600">0 ₫ (Miễn phí)</strong>
                </div>

                <div className="flex justify-between">
                  <span>Bảo hành chính hãng:</span>
                  <strong className="text-slate-800">10 Năm</strong>
                </div>

                <div className="flex justify-between">
                  <span>Ưu đãi sạc pin VIETCHARGE:</span>
                  <strong className="text-emerald-600">Miễn phí theo chính sách</strong>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-[#0B0B0C] text-[#F5F3EE]">
                <span className="text-[10px] text-[#C9C5BD] font-semibold uppercase tracking-[0.18em] block">
                  SỐ TIỀN ĐẶT CỌC (10% GIÁ TRỊ ĐƠN):
                </span>
                <div className="font-display text-3xl font-medium mt-1 text-white">{toVnd(depositAmount)}</div>
                <span className="text-[11px] text-[#C9C5BD]/80 mt-1 block">
                  Khoản tiền cọc sẽ được cấn trừ trực tiếp khi nhận xe
                </span>
              </div>

              {error && (
                <p className="text-xs text-red-600 bg-red-50 p-3 rounded-xl border border-red-200">{error}</p>
              )}

              <button
                type="button"
                onClick={handleConfirmOrderAndPay}
                disabled={loading}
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
                    <span>Xác nhận &amp; Thanh toán cọc</span>
                  </>
                )}
              </button>

              <div className="text-center text-[11px] text-slate-400 space-y-1">
                <p>✓ Cổng thanh toán được mã hóa và bảo mật tuyệt đối</p>
                <p>✓ Cam kết hoàn tiền cọc minh bạch theo chính sách Lạc Việt EV</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
