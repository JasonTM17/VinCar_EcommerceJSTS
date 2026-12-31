"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { formatVND, toBigIntOrZero } from "@/lib/formatters";
import {
  addGuestCartItem,
  readGuestCart,
  removeGuestCartItem,
  writeGuestCart,
} from "@/lib/guest-cart";
import { mergeGuestCart } from "@/lib/guest-cart-merge";
import {
  cartDealEmailEnabled,
  cartItemPriceLabel,
  cartReasonLabels,
  cartUnavailableReasonVi,
  cartUnavailableTotalsNote,
  normalizeCartResponse,
  type CartResponse,
} from "@/lib/cart-ui";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

const EMPTY: CartResponse = normalizeCartResponse(null);

export function CartPage() {
  const { token, isLoggedIn, loading: authLoading } = useAuth();
  const tokenRef = useRef(token);
  const [cart, setCart] = useState<CartResponse>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [prefSaving, setPrefSaving] = useState(false);
  const [prefMessage, setPrefMessage] = useState("");
  const [prefError, setPrefError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    tokenRef.current = token;
    setMessage("");
    setPrefMessage("");
    setPrefError("");
    setBusyKey(null);
    setConfirmRemoveId(null);
  }, [token]);

  const load = useCallback(() => {
    let live = true;
    if (authLoading) {
      setLoading(true);
      return () => {
        live = false;
      };
    }
    setLoading(true);
    setFailed(false);

    if (token) {
      mergeGuestCart(token)
        .catch(() => ({ merged: 0, remaining: 0, limitReached: false }))
        .then(async (mergeResult) => {
          if (!live) return;
          const res = await apiFetch<unknown>("/me/cart", { token });
          if (!live) return;
          setCart(normalizeCartResponse(res));
          if (mergeResult.merged > 0) {
            setMessage(
              mergeResult.remaining > 0
                ? `Đã đồng bộ ${mergeResult.merged} xe từ giỏ tạm; còn ${mergeResult.remaining} xe chưa đồng bộ.`
                : `Đã đồng bộ ${mergeResult.merged} xe từ giỏ tạm vào tài khoản.`,
            );
          } else if (mergeResult.limitReached) {
            setMessage("Giỏ tài khoản đã đủ 50 xe nên một số xe trong giỏ tạm chưa được đồng bộ.");
          } else if (mergeResult.remaining > 0) {
            setMessage(`Còn ${mergeResult.remaining} xe trong giỏ tạm chưa đồng bộ được. Hãy thử tải lại.`);
          }
        })
        .catch((err) => {
          if (!live) return;
          setCart(EMPTY);
          setFailed(true);
          setMessage(apiErrorMessageVi(err));
        })
        .finally(() => {
          if (live) setLoading(false);
        });
      return () => {
        live = false;
      };
    }

    const ids = readGuestCart();
    if (ids.length === 0) {
      setCart(EMPTY);
      setLoading(false);
      return;
    }
    apiFetch<unknown>("/cart/preview", {
      method: "POST",
      body: JSON.stringify({ trimIds: ids }),
    })
      .then((res) => {
        if (!live) return;
        const normalized = normalizeCartResponse(res);
        setCart(normalized);
        if (normalized.unavailableIds.length > 0) {
          const stale = new Set(normalized.unavailableIds);
          writeGuestCart(readGuestCart().filter((id) => !stale.has(id)));
        }
      })
      .catch((err) => {
        if (!live) return;
        setCart(EMPTY);
        setFailed(true);
        setMessage(apiErrorMessageVi(err));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [authLoading, token, reloadKey]);

  useEffect(() => load(), [load]);

  useEffect(() => {
    if (token) return;
    const syncGuest = () => setReloadKey((value) => value + 1);
    window.addEventListener("storage", syncGuest);
    return () => window.removeEventListener("storage", syncGuest);
  }, [token]);

  async function removeItem(trimId: string) {
    if (busyKey) return;
    setConfirmRemoveId(null);
    setBusyKey(trimId);
    setMessage("");
    try {
      if (!token) {
        removeGuestCartItem(trimId);
        setMessage("Đã bỏ xe khỏi giỏ hàng tạm.");
        setReloadKey((value) => value + 1);
        return;
      }
      await apiFetch("/me/cart/" + encodeURIComponent(trimId), { method: "DELETE", token });
      setMessage("Đã bỏ xe khỏi giỏ hàng.");
      setReloadKey((value) => value + 1);
    } catch (err) {
      setMessage(apiErrorMessageVi(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function addRecommendation(trimId: string, name: string) {
    if (busyKey) return;
    setBusyKey("rec-" + trimId);
    setMessage("");
    try {
      if (!token) {
        const result = addGuestCartItem(trimId);
        if (!result.ok) {
          setMessage(
            result.reason === "LIMIT"
              ? "Giỏ hàng tạm đã đủ 50 xe. Hãy xóa bớt trước khi thêm."
              : "Mã phiên bản xe không hợp lệ.",
          );
          return;
        }
        setMessage(
          result.already ? `${name} đã có trong giỏ hàng tạm.` : `Đã thêm ${name} vào giỏ hàng tạm.`,
        );
        setReloadKey((value) => value + 1);
        return;
      }
      await apiFetch("/me/cart", { method: "POST", token, body: JSON.stringify({ trimId }) });
      setMessage(`Đã thêm ${name} vào giỏ hàng.`);
      setReloadKey((value) => value + 1);
    } catch (err) {
      setMessage(apiErrorMessageVi(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function toggleEmailOptIn(next: boolean) {
    if (!token || prefSaving) return;
    const requestToken = token;
    setPrefSaving(true);
    setPrefMessage("");
    setPrefError("");
    try {
      const saved = await apiFetch<unknown>("/me/cart/preferences", {
        method: "PUT",
        token,
        body: JSON.stringify({ cartDealEmail: next }),
      });
      if (tokenRef.current !== requestToken) return;
      const enabled = saved === undefined ? next : cartDealEmailEnabled(saved);
      setCart((current) => ({ ...current, emailOptIn: enabled }));
      setPrefMessage(
        enabled
          ? "Đã bật email ưu đãi cho xe trong giỏ hàng."
          : "Đã tắt email ưu đãi cho xe trong giỏ hàng.",
      );
    } catch (err) {
      if (tokenRef.current !== requestToken) return;
      setPrefError(apiErrorMessageVi(err));
    } finally {
      setPrefSaving(false);
    }
  }

  const unavailableTotalsNote = cartUnavailableTotalsNote(cart.items);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0066CC]">Lạc Việt EV</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-950">
            {isLoggedIn ? "Giỏ hàng của bạn" : "Giỏ hàng tạm của bạn"}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading}
          className={`inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 px-4 text-xs font-semibold text-slate-800 disabled:opacity-60 ${FOCUS}`}
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          Tải lại
        </button>
      </div>

      {!isLoggedIn && (
        <section className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4">
          <p className="max-w-2xl text-xs leading-relaxed text-slate-700">
            Bạn có thể chọn xe và thêm vào giỏ ngay mà không cần đăng nhập — giỏ được lưu trên thiết bị này.
            Đăng nhập để đồng bộ giỏ hàng vào tài khoản, nhận email ưu đãi và tiếp tục đặt cọc.
          </p>
          <Link
            href="/login?next=%2Fcart"
            className={`inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 text-xs font-semibold text-white ${FOCUS}`}
          >
            Đăng nhập để đồng bộ
          </Link>
        </section>
      )}

      <p role="status" className="mt-3 min-h-5 text-xs font-medium text-slate-700">
        {message}
      </p>

      {loading ? (
        <p role="status" className="mt-6 text-sm text-slate-500">
          Đang tải giỏ hàng...
        </p>
      ) : failed ? (
        <div role="alert" className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
          <p className="font-semibold">{message || "Không tải được giỏ hàng."}</p>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className={`mt-3 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-4 text-xs font-semibold text-white ${FOCUS}`}
          >
            Thử lại
          </button>
        </div>
      ) : (
        <>
          {token ? (
            <section aria-label="Email ưu đãi" className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/60 p-5">
              <label
                htmlFor="cart-deal-email"
                className={`flex min-h-11 cursor-pointer items-start gap-3 text-sm font-semibold text-slate-950 ${FOCUS}`}
              >
                <input
                  id="cart-deal-email"
                  type="checkbox"
                  role="switch"
                  aria-checked={cart.emailOptIn}
                  checked={cart.emailOptIn}
                  disabled={prefSaving}
                  onChange={(event) => void toggleEmailOptIn(event.target.checked)}
                  className={`mt-0.5 h-5 w-5 shrink-0 accent-[#0066CC] disabled:opacity-60 ${FOCUS}`}
                />
                <span>Nhận email khi xe trong giỏ hàng đang được giảm giá</span>
              </label>
              <p className="mt-1 text-xs text-slate-600">
                Chỉ gửi khi bạn chủ động bật. Có thể tắt tại đây bất kỳ lúc nào.
              </p>
              {prefError && (
                <p role="alert" className="mt-2 text-xs font-semibold text-red-700">
                  {prefError}
                </p>
              )}
              <p role="status" className="mt-1 text-xs text-slate-700">
                {prefMessage}
              </p>
            </section>
          ) : (
            <section aria-label="Email ưu đãi" className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-sm font-semibold text-slate-950">Muốn nhận email khi xe trong giỏ giảm giá?</p>
              <p className="mt-1 text-xs text-slate-600">
                Đăng nhập để bật thông báo ưu đãi; giỏ tạm hiện tại sẽ được chuyển vào tài khoản của bạn.
              </p>
            </section>
          )}

          {cart.items.length === 0 ? (
            <section className="mt-8 rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm text-slate-600">
                {isLoggedIn ? "Giỏ hàng đang trống." : "Giỏ hàng tạm đang trống."}
              </p>
              <Link
                href="/vehicles"
                className={`mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-slate-950 px-5 text-sm font-semibold text-white ${FOCUS}`}
              >
                Khám phá mẫu xe
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </section>
          ) : (
            <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <section aria-label="Xe trong giỏ" className="space-y-4">
                {cart.items.map((item) => (
                  <article
                    key={item.id}
                    className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row"
                  >
                    {item.image ? (
                      <img
                        src={item.image}
                        alt=""
                        className="h-28 w-full shrink-0 rounded-xl bg-slate-50 object-contain sm:w-40"
                        loading="lazy"
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            {item.brandName}
                          </p>
                          <h2 className="text-lg font-extrabold text-slate-950">
                            {item.modelName} <span className="font-medium text-slate-600">· {item.trimName}</span>
                          </h2>
                          <p className="mt-1 text-xs text-slate-500">
                            {item.seats} chỗ · {item.rangeKm} km · {item.powertrain}
                          </p>
                        </div>
                        {!item.available && (
                          <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-semibold text-amber-800">
                            {cartUnavailableReasonVi(item.reason)}
                          </span>
                        )}
                      </div>

                      {item.available && item.promotions.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {item.promotions.map((promo) => (
                            <span
                              key={promo.id}
                              className="rounded-full bg-red-50 px-3 py-1 text-[11px] font-semibold text-red-700"
                            >
                              {promo.name} · {promo.code}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-baseline gap-2">
                        {cartItemPriceLabel(item) && (
                          <span className="text-xs font-semibold text-slate-500">
                            {cartItemPriceLabel(item)}
                          </span>
                        )}
                        {item.available ? (
                          <strong className="text-lg tabular-nums text-slate-950">
                            {formatVND(item.finalPriceVnd)}
                          </strong>
                        ) : (
                          <span className="text-base font-semibold tabular-nums text-slate-500">
                            {formatVND(item.finalPriceVnd)}
                          </span>
                        )}
                        {item.available && toBigIntOrZero(item.discountVnd) > 0n && (
                          <>
                            <span className="text-xs tabular-nums text-slate-400 line-through">
                              {formatVND(item.basePriceVnd)}
                            </span>
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                              Tiết kiệm {formatVND(item.discountVnd)}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-4">
                        <Link
                          href={`/vehicles/${item.slug}?trim=${encodeURIComponent(item.trimId)}`}
                          className={`inline-flex min-h-11 items-center text-sm font-semibold text-[#0066CC] underline ${FOCUS}`}
                        >
                          Xem xe
                        </Link>
                        {item.available && (
                          <Link
                            href={`/configurator?model=${encodeURIComponent(item.slug)}&trim=${encodeURIComponent(item.trimId)}`}
                            className={`inline-flex min-h-11 items-center text-sm font-semibold text-slate-800 underline ${FOCUS}`}
                          >
                            Cấu hình &amp; đặt cọc
                          </Link>
                        )}
                        {confirmRemoveId === item.trimId ? (
                          <span className="inline-flex flex-wrap items-center gap-2" role="group" aria-label="Xác nhận bỏ xe khỏi giỏ">
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() => void removeItem(item.trimId)}
                              className={`inline-flex min-h-11 items-center rounded-full bg-red-600 px-3 text-xs font-semibold text-white disabled:opacity-60 ${FOCUS}`}
                            >
                              {busyKey === item.trimId ? "Đang xóa..." : "Xác nhận bỏ"}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey !== null}
                              onClick={() => setConfirmRemoveId(null)}
                              className={`inline-flex min-h-11 items-center rounded-full border border-slate-300 px-3 text-xs font-semibold text-slate-700 disabled:opacity-60 ${FOCUS}`}
                            >
                              Hủy
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => setConfirmRemoveId(item.trimId)}
                            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-red-700 disabled:opacity-60 ${FOCUS}`}
                          >
                            <Trash2 aria-hidden="true" className="h-4 w-4" />
                            Bỏ khỏi giỏ
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </section>

              <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5">
                <h2 className="text-base font-bold text-slate-950">Tạm tính</h2>
                <dl className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-600">Giá niêm yết</dt>
                    <dd className="tabular-nums text-slate-900">{formatVND(cart.totals.baseTotalVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-600">Ưu đãi</dt>
                    <dd className="tabular-nums text-emerald-700">-{formatVND(cart.totals.discountTotalVnd)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-slate-100 pt-2 text-base font-bold">
                    <dt>Tổng dự kiến</dt>
                    <dd className="tabular-nums text-slate-950">{formatVND(cart.totals.finalTotalVnd)}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs text-slate-500">
                  Giá tham khảo theo niêm yết và chương trình đang áp dụng; chưa gồm phí lăn bánh.
                </p>
                {unavailableTotalsNote && (
                  <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                    {unavailableTotalsNote}
                  </p>
                )}
              </aside>
            </div>
          )}

          <section aria-label="Gợi ý xe tiếp theo" className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#D01828]">
                  Dành riêng cho giỏ hàng của bạn
                </p>
                <h2 className="mt-1 text-2xl font-extrabold text-slate-950">Gợi ý xe tiếp theo</h2>
              </div>
              {cart.items.length > 0 && (
                <p className="text-xs text-slate-500">
                  Dựa trên phân khúc, kiểu dáng, hệ truyền động và giá xe trong giỏ.
                </p>
              )}
            </div>

            {cart.items.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">Thêm xe vào giỏ để nhận gợi ý phù hợp.</p>
            ) : cart.recommendations.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">Chưa có mẫu xe phù hợp khác trong danh mục.</p>
            ) : (
              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {cart.recommendations.map((rec) => (
                  <article key={rec.modelId} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4">
                    {rec.image ? (
                      <img
                        src={rec.image}
                        alt=""
                        className="mb-3 h-28 w-full rounded-xl bg-slate-50 object-contain"
                        loading="lazy"
                      />
                    ) : null}
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{rec.brandName}</p>
                    <h3 className="mt-0.5 text-base font-extrabold text-slate-950">{rec.name}</h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {rec.trim.name} · {rec.seats} chỗ · {rec.trim.rangeKm} km
                    </p>
                    <p className="mt-2 text-sm font-bold tabular-nums text-slate-950">
                      {formatVND(rec.trim.basePriceVnd)}
                    </p>
                    <ul className="mt-2 flex flex-wrap gap-1.5">
                      {cartReasonLabels(rec.reasonCodes)
                        .slice(0, 3)
                        .map((label) => (
                          <li
                            key={label}
                            className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                          >
                            {label}
                          </li>
                        ))}
                    </ul>
                    <div className="mt-auto flex flex-wrap items-center gap-3 pt-4">
                      <Link
                        href={`/vehicles/${rec.slug}?trim=${encodeURIComponent(rec.trimId)}`}
                        className={`inline-flex min-h-11 items-center text-sm font-semibold text-[#0066CC] underline ${FOCUS}`}
                      >
                        Xem xe
                      </Link>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void addRecommendation(rec.trimId, rec.name)}
                        className={`inline-flex min-h-11 items-center rounded-full border border-slate-300 px-3 text-xs font-semibold text-slate-800 disabled:opacity-60 ${FOCUS}`}
                      >
                        {busyKey === "rec-" + rec.trimId ? "Đang thêm..." : "Thêm vào giỏ"}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
