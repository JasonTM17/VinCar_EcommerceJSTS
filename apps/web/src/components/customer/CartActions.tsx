"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/hooks/useAuth";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { addGuestCartItem, GUEST_CART_EVENT, guestCartContains } from "@/lib/guest-cart";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

export function AddToCartButton({ trimId, modelName }: { trimId: string; modelName: string }) {
  const { token, isLoggedIn, loading: authLoading } = useAuth();
  const [inCart, setInCart] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    setError("");
    if (!isLoggedIn || !token) {
      setInCart(guestCartContains(trimId));
      const syncGuest = () => setInCart(guestCartContains(trimId));
      window.addEventListener(GUEST_CART_EVENT, syncGuest);
      window.addEventListener("storage", syncGuest);
      return () => {
        cancelled = true;
        window.removeEventListener(GUEST_CART_EVENT, syncGuest);
        window.removeEventListener("storage", syncGuest);
      };
    }
    setInCart(false);
    apiFetch<{ items?: Array<{ trimId?: string }> }>("/me/cart", { token })
      .then((res) => {
        if (!cancelled) {
          setInCart(Array.isArray(res?.items) && res.items.some((item) => item?.trimId === trimId));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [authLoading, isLoggedIn, token, trimId]);

  async function add() {
    if (pending) return;
    if (!isLoggedIn || !token) {
      setError("");
      const result = addGuestCartItem(trimId);
      if (!result.ok) {
        setError(
          result.reason === "LIMIT"
            ? "Giỏ hàng tạm đã đủ 50 xe. Hãy xóa bớt trước khi thêm."
            : "Mã phiên bản xe không hợp lệ.",
        );
        return;
      }
      setInCart(true);
      return;
    }
    setPending(true);
    setError("");
    try {
      await apiFetch<{ trimId?: string }>("/me/cart", {
        method: "POST",
        token,
        body: JSON.stringify({ trimId }),
      });
      setInCart(true);
    } catch (err) {
      setError(apiErrorMessageVi(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={authLoading || pending || inCart}
        onClick={() => void add()}
        className={`inline-flex min-h-11 items-center rounded-full bg-[#0066CC] px-4 py-2 text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:bg-[#0052A3] disabled:opacity-70 ${FOCUS}`}
      >
        {inCart ? "Đã trong giỏ" : pending ? "Đang thêm..." : "Thêm vào giỏ hàng"}
      </button>
      {inCart && (
        <Link href="/cart" className={`inline-flex min-h-11 items-center text-xs font-bold text-[#0066CC] underline ${FOCUS}`}>
          Xem giỏ hàng
        </Link>
      )}
      {error && (
        <span role="alert" className="max-w-full text-[11px] font-semibold text-red-700">
          Chưa thêm được vào giỏ ({modelName}). {error}
        </span>
      )}
    </span>
  );
}
