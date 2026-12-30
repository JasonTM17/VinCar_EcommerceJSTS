"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { EditorialPanel } from "@/components/storefront/EditorialPanel";
import { IntroFilmPanel } from "@/components/storefront/IntroFilmPanel";
import { useStorefront } from "@/components/storefront/storefront-context";
import { useAuth } from "@/hooks/useAuth";
import {
  compareFacts,
  filterShowcase,
  HEADER_TOOLS,
  TECHNOLOGIES,
  catalogSearchPath,
  findVehicle,
  installmentLabel,
  lowestPriceVnd,
  showcaseCards,
  vrAvailability,
  type CatalogVehicle,
} from "@/lib/storefront-ui";
import { STORAGE_KEYS } from "@/lib/storage-keys";

type DealerRow = {
  id: string;
  name: string;
  province: string;
  city: string;
  address: string;
  phone: string;
  vrUrl?: string | null;
};

type SlotRow = { id: string; date: string; startTime: string; capacity: number; booked: number };

type FinanceResult = {
  monthlyPaymentVnd: string;
  totalInterestVnd: string;
  totalPaymentVnd: string;
};

export function CustomerToolDialogs({ returnFocusRef }: { returnFocusRef?: RefObject<HTMLElement | null> } = {}) {
  const { overlay, tool, vehicles, dismiss } = useStorefront();
  const dialogId = overlay.dialogId;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = "customer-tool-dialog-title";

  // Move focus into the dialog while open, keep Tab inside it, and return
  // focus to the trigger when it closes without a route change.
  useEffect(() => {
    if (!dialogId) return;
    const node = dialogRef.current;
    const previous =
      returnFocusRef?.current ??
      (document.activeElement instanceof HTMLElement && !node?.contains(document.activeElement) ? document.activeElement : null);
    const openedPath = window.location.pathname;
    const frame = window.requestAnimationFrame(() => {
      if (node && !node.contains(document.activeElement)) node.focus();
    });
    const focusable = () =>
      Array.from(
        node?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0 && element.getAttribute("aria-hidden") !== "true");
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape and the backdrop both close: a modal that only reacts to a click
      // is unusable for keyboard and screen-reader users.
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        node.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === node || active === first || !node.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !node.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      if (previous && previous !== document.body && previous.isConnected && window.location.pathname === openedPath) {
        const target = previous;
        window.requestAnimationFrame(() => {
          if (target.isConnected) target.focus();
        });
      }
    };
  }, [dialogId, dismiss, returnFocusRef]);

  if (!dialogId) return null;
  const title = HEADER_TOOLS.find((item) => item.id === dialogId)?.label ?? "Công cụ";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/60 px-0 py-0 backdrop-blur-sm sm:items-center sm:px-4 sm:py-10"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && dismiss()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        aria-labelledby={titleId}
        tabIndex={-1}
        className="flex max-h-[92vh] max-h-[92dvh] w-full min-w-0 max-w-4xl flex-col overflow-hidden rounded-t-3xl bg-white text-slate-900 shadow-2xl outline-none sm:max-h-[85vh] sm:max-h-[85dvh] sm:rounded-3xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-7 sm:py-5">
          <h2 id={titleId} className="min-w-0 break-words font-display text-xl text-slate-950 sm:text-2xl">{title}</h2>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Đóng"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 p-2 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="custom-scrollbar min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-4 sm:p-7">
          {dialogId === "intro-film" && <IntroFilmPanel onClose={dismiss} />}
          {dialogId === "vr-showroom" && <VrPanel onClose={dismiss} />}
          {dialogId === "compare" && <ComparePanel initialSlugs={tool.compareSlugs} vehicles={vehicles} />}
          {dialogId === "cost-estimator" && <CostPanel vehicles={vehicles} modelSlug={tool.modelSlug} />}
          {dialogId === "showrooms" && <ShowroomPanel />}
          {dialogId === "test-drive" && <TestDrivePanel vehicles={vehicles} modelSlug={tool.modelSlug} />}
          {dialogId === "search" && <SearchPanel />}
          {dialogId === "product-detail" && <ProductPanel vehicles={vehicles} modelSlug={tool.modelSlug} />}
          {dialogId === "tech-detail" && <TechPanel techId={tool.techId} />}
        </div>
      </div>
    </div>
  );
}

function useDealers(active: boolean) {
  const [dealers, setDealers] = useState<DealerRow[]>([]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    apiFetch<DealerRow[]>("/dealers")
      .then((rows) => {
        if (!cancelled) setDealers(rows);
      })
      .catch(() => {
        if (!cancelled) setDealers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [active]);
  return dealers;
}

function VrPanel({ onClose }: { onClose: () => void }) {
  const dealers = useDealers(true);
  const [dealerId, setDealerId] = useState("");
  const dealer = dealers.find((item) => item.id === dealerId) ?? dealers[0];
  const mode = vrAvailability(dealer?.vrUrl);

  return (
    <div className="space-y-4">
      <label className="block text-sm">
        Showroom
        <select value={dealer?.id ?? ""} onChange={(event) => setDealerId(event.target.value)} aria-label="Showroom" className="mt-1 w-full min-w-0 max-w-full rounded-xl border border-slate-200 px-3 py-2">
          {dealers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      {mode === "embed" && dealer?.vrUrl ? (
        <div className="space-y-2">
          <iframe
            title={`VR ${dealer.name}`}
            src={dealer.vrUrl}
            allow="xr; fullscreen; gyroscope; accelerometer"
            allowFullScreen
            loading="lazy"
            // Our own /vr/<id> stage is trusted same-origin content and needs
            // allow-same-origin so its API calls are not CORS-blocked from the
            // opaque sandbox origin. External https 360-tour providers stay on
            // the strict sandbox — scripts+same-origin together would be a
            // sandbox escape for untrusted content.
            sandbox={dealer.vrUrl.startsWith("/") ? "allow-scripts allow-same-origin allow-forms allow-popups" : "allow-scripts allow-forms allow-popups"}
            className="h-80 w-full rounded-2xl border-0 sm:h-[60vh]"
          />
          <a href={dealer.vrUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center text-sm font-semibold text-[#0066CC]">
            Mở toàn trang trong tab mới
          </a>
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-950 px-6 py-10 text-white">
          <p className="text-lg font-extrabold">Xem showroom ảo tại {dealer?.name ?? "điểm này"}</p>
          <p className="mt-1 text-sm text-white/70">Trải nghiệm xe 3D ngay trong ứng dụng của Lạc Việt EV.</p>
          {dealer && (
            <Link href={`/vr/${dealer.id}`} onClick={onClose} className="mt-4 inline-flex rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-950">
              Mở showroom ảo
            </Link>
          )}
          <Link href="/dealers" onClick={onClose} className="ml-3 mt-4 inline-flex rounded-full border border-white/30 px-4 py-2 text-sm font-semibold text-white">
            Xem hệ thống showroom
          </Link>
        </div>
      )}
    </div>
  );
}

function ShowroomPanel() {
  const dealers = useDealers(true);
  if (dealers.length === 0) return <p className="text-sm text-slate-500">Chưa tải được danh sách showroom.</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {dealers.map((dealer) => (
        <li key={dealer.id} className="rounded-2xl border border-slate-200 p-4">
          <p className="font-semibold">{dealer.name}</p>
          <p className="mt-1 text-sm text-slate-600">{dealer.address}</p>
          <p className="mt-1 text-sm">{dealer.phone}</p>
          <Link href="/dealers" className="mt-2 inline-flex text-sm font-semibold text-[#0066CC]">
            Trang showroom
          </Link>
        </li>
      ))}
    </ul>
  );
}

function ComparePanel({ vehicles, initialSlugs }: { vehicles: CatalogVehicle[]; initialSlugs: string[] }) {
  const cards = showcaseCards(vehicles);
  const [slugs, setSlugs] = useState<string[]>(initialSlugs.slice(0, 3));
  const chosen = slugs.map((slug) => cards.find((card) => card.slug === slug)).filter((card): card is NonNullable<typeof card> => Boolean(card));

  return (
    <div className="space-y-4">
      <div className="grid min-w-0 gap-2 sm:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <select
            key={index}
            aria-label={`Xe so sánh ${index + 1}`}
            value={slugs[index] ?? ""}
            onChange={(event) => {
              const next = [...slugs];
              next[index] = event.target.value;
              setSlugs(next.filter(Boolean));
            }}
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
          >
            <option value="">Chọn xe</option>
            {cards
              .filter((card) => !slugs.some((s, i) => i !== index && s === card.slug))
              .map((card) => (
                <option key={card.slug} value={card.slug}>
                  {card.name}
                </option>
              ))}
          </select>
        ))}
      </div>
      {chosen.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr>
                <th className="py-2 pr-3 font-medium text-slate-500">Hạng mục</th>
                {chosen.map((card) => (
                  <th key={card.slug} className="py-2 pr-3">
                    <Link href={`/vehicles/${card.slug}`} className="font-semibold text-slate-950">
                      {card.name}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compareFacts(chosen).map((row) => (
                <tr key={row.id}>
                  <td className="py-2 pr-3 text-slate-500">{row.label}</td>
                  {row.values.map((value, index) => (
                    <td key={`${row.id}-${chosen[index]?.slug}`} className={row.leadIndex === index ? "py-2 pr-3 font-semibold text-[#0066CC]" : "py-2 pr-3"}>
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {chosen.length >= 2 ? (
        <p className="text-xs text-slate-500">Ô xanh là mức nhỉnh hơn theo đúng số catalog: giá thấp hơn, tầm xa hơn, nhiều chỗ hơn.</p>
      ) : (
        <p className="text-xs text-slate-500">Chọn ít nhất hai xe để thấy mục nào nhỉnh hơn.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {chosen.length >= 2 && (
          <Link href={`/compare?models=${chosen.map((card) => card.slug).join(",")}`} className="rounded-full bg-[#0066CC] px-4 py-1.5 text-sm font-semibold text-white">
            Mở trang so sánh chi tiết
          </Link>
        )}
        {chosen.map((card) => (
          <Link key={card.slug} href={`/finance?price=${card.priceVnd}`} className="text-sm font-semibold text-[#0066CC]">
            Trả góp {card.name}
          </Link>
        ))}
      </div>
    </div>
  );
}

function CostPanel({
  vehicles,
  modelSlug,
}: {
  vehicles: CatalogVehicle[];
  modelSlug: string | null;
}) {
  const vehicle = findVehicle(vehicles, modelSlug) ?? vehicles.find((item) => !item.status || item.status === "PUBLISHED");
  const principalDefault = vehicle ? lowestPriceVnd(vehicle.trims) ?? "500000000" : "500000000";
  const [principal, setPrincipal] = useState(principalDefault);
  const [rateBps, setRateBps] = useState("750");
  const [termMonths, setTermMonths] = useState("36");
  const [method, setMethod] = useState<"EQUAL_PAYMENT" | "EQUAL_PRINCIPAL">("EQUAL_PAYMENT");
  const [result, setResult] = useState<FinanceResult | null>(null);
  const [error, setError] = useState("");
  const payment = installmentLabel(result);

  async function simulate() {
    setError("");
    setResult(null);
    if (!/^\d+$/.test(principal) || principal === "0") {
      setError("Số tiền vay phải là số nguyên VND.");
      return;
    }
    try {
      const response = await apiFetch<FinanceResult>("/finance/simulate", {
        method: "POST",
        body: JSON.stringify({
          principalVnd: principal,
          annualRateBps: Number(rateBps),
          termMonths: Number(termMonths),
          method,
        }),
      });
      setResult(response);
    } catch {
      setError("Chưa lấy được lịch trả góp.");
    }
  }

  return (
    <form
      className="grid min-w-0 gap-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        void simulate();
      }}
    >
      <label className="text-sm">
        Số tiền vay (VND)
        <input value={principal} onChange={(event) => setPrincipal(event.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" className="mt-1 w-full min-w-0 max-w-full rounded-xl border px-3 py-2" />
      </label>
      <label className="text-sm">
        Lãi suất (bps, 750 = 7,5%/năm)
        <input value={rateBps} onChange={(event) => setRateBps(event.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" className="mt-1 w-full min-w-0 max-w-full rounded-xl border px-3 py-2" />
      </label>
      <label className="text-sm">
        Kỳ hạn (tháng)
        <input value={termMonths} onChange={(event) => setTermMonths(event.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" className="mt-1 w-full min-w-0 max-w-full rounded-xl border px-3 py-2" />
      </label>
      <label className="text-sm">
        Phương thức
        <select value={method} onChange={(event) => setMethod(event.target.value as "EQUAL_PAYMENT" | "EQUAL_PRINCIPAL")} className="mt-1 w-full min-w-0 max-w-full rounded-xl border px-3 py-2">
          <option value="EQUAL_PAYMENT">Trả đều</option>
          <option value="EQUAL_PRINCIPAL">Gốc đều</option>
        </select>
      </label>
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
        <button type="submit" className="rounded-full bg-[#0066CC] px-4 py-2 text-sm font-semibold text-white">
          Tính trả góp
        </button>
        <Link href="/finance" className="text-sm font-semibold text-[#0066CC]">
          Mở trang trả góp
        </Link>
      </div>
      {payment && <p aria-live="polite" className="sm:col-span-2 font-display text-3xl">{payment} / tháng</p>}
      {error && <p role="alert" className="sm:col-span-2 text-sm text-red-600">{error}</p>}
    </form>
  );
}

function TestDrivePanel({ vehicles, modelSlug }: { vehicles: CatalogVehicle[]; modelSlug: string | null }) {
  const { isLoggedIn } = useAuth();
  const dealers = useDealers(true);
  const cards = showcaseCards(vehicles);
  const [dealerId, setDealerId] = useState("");
  const [slug, setSlug] = useState(modelSlug ?? cards[0]?.slug ?? "");
  const [slots, setSlots] = useState<SlotRow[]>([]);
  const [slotId, setSlotId] = useState("");
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const dealer = dealerId || dealers[0]?.id || "";

  useEffect(() => {
    if (!dealer) return;
    const controller = new AbortController();
    setSlotId("");
    setSlotsLoading(true);
    apiFetch<SlotRow[]>(`/test-drive-slots?dealerId=${encodeURIComponent(dealer)}`, { signal: controller.signal })
      .then((rows) => {
        if (controller.signal.aborted) return;
        setSlots(rows);
        setSlotId(rows.find((row) => row.booked < row.capacity)?.id ?? "");
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setSlots([]);
        setSlotId("");
      })
      .finally(() => {
        if (!controller.signal.aborted) setSlotsLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [dealer]);

  async function submit() {
    const token = window.localStorage.getItem(STORAGE_KEYS.token);
    if (!token) {
      setMessage({ text: "Đăng nhập để gửi lịch lái thử.", tone: "error" });
      return;
    }
    if (!dealer || !slotId || !slug) {
      setMessage({ text: "Chọn showroom, khung giờ và mẫu xe.", tone: "error" });
      return;
    }
    try {
      await apiFetch("/test-drives", {
        method: "POST",
        token,
        body: JSON.stringify({ dealerId: dealer, slotId, modelSlug: slug }),
      });
      setMessage({ text: "Đã đăng ký lái thử.", tone: "ok" });
    } catch {
      setMessage({ text: "Chưa đặt được lịch. Kiểm tra khung giờ còn chỗ.", tone: "error" });
    }
  }

  return (
    <form
      className="grid min-w-0 gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <select
        value={dealer}
        onChange={(event) => {
          setDealerId(event.target.value);
          setSlotId("");
        }}
        aria-label="Showroom lái thử" className="w-full min-w-0 max-w-full rounded-xl border px-3 py-2"
      >
        {dealers.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
      <select value={slug} onChange={(event) => setSlug(event.target.value)} aria-label="Mẫu xe lái thử" className="w-full min-w-0 max-w-full rounded-xl border px-3 py-2">
        {cards.map((card) => (
          <option key={card.slug} value={card.slug}>
            {card.name}
          </option>
        ))}
      </select>
      <select value={slotId} onChange={(event) => setSlotId(event.target.value)} aria-label="Khung giờ lái thử" disabled={slotsLoading} className="w-full min-w-0 max-w-full rounded-xl border px-3 py-2 disabled:opacity-60">
        <option value="">
          {slotsLoading ? "Đang tải khung giờ..." : slots.length === 0 ? "Không còn khung giờ trống" : "Khung giờ"}
        </option>
        {slots.map((slot) => {
          const full = slot.booked >= slot.capacity;
          return (
            <option key={slot.id} value={slot.id} disabled={full}>
              {new Date(slot.date).toLocaleDateString("vi-VN")} · {slot.startTime}
              {full ? " (Hết chỗ)" : ""}
            </option>
          );
        })}
      </select>
      <div className="flex flex-wrap items-center gap-3">
        {isLoggedIn ? (
          <button type="submit" className="inline-flex min-h-10 items-center rounded-full bg-[#0066CC] px-4 py-2 text-sm font-semibold text-white">
            Gửi đăng ký
          </button>
        ) : (
          <Link
            href={`/login?next=${encodeURIComponent("/test-drive")}`}
            className="inline-flex min-h-10 items-center rounded-full bg-[#0066CC] px-4 py-2 text-sm font-semibold text-white"
          >
            Đăng nhập để gửi đăng ký
          </Link>
        )}
        <Link href="/test-drive" className="inline-flex min-h-10 items-center text-sm font-semibold text-[#0066CC]">
          Mở trang lái thử
        </Link>
      </div>
      {message && (
        <p role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "text-sm font-medium text-red-600" : "text-sm font-medium text-emerald-700"}>
          {message.text}
        </p>
      )}
    </form>
  );
}

function SearchPanel() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogVehicle[]>([]);
  const path = useMemo(() => catalogSearchPath(query), [query]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      apiFetch<{ data: CatalogVehicle[] }>(path)
        .then((response) => {
          if (!cancelled) setResults(response.data ?? []);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [path]);

  const cards = filterShowcase(showcaseCards(results), { query });

  return (
    <div>
      <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm mẫu xe" aria-label="Tìm mẫu xe" className="w-full min-w-0 max-w-full rounded-xl border border-slate-200 px-3 py-2" autoFocus />
      {query.trim() && cards.length === 0 ? (
        <p role="status" className="mt-4 text-sm text-slate-500">
          Không tìm thấy mẫu xe phù hợp.
        </p>
      ) : (
        <ul className="mt-4 divide-y">
          {cards.map((card) => (
            <li key={card.slug} className="flex items-center justify-between py-3">
              <Link href={`/vehicles/${card.slug}`} className="inline-flex min-h-10 items-center font-medium">
                {card.name}
              </Link>
              <span className="text-sm font-semibold text-[#0066CC]">{card.priceLabel}</span>
            </li>
          ))}
        </ul>
      )}
      {query.trim() && cards.length > 0 && (
        <Link href={catalogSearchPath(query)} className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-[#0066CC]">
          Xem tất cả kết quả cho “{query.trim()}”
        </Link>
      )}
    </div>
  );
}

function ProductPanel({ vehicles, modelSlug }: { vehicles: CatalogVehicle[]; modelSlug: string | null }) {
  const cards = showcaseCards(vehicles);
  const [slug, setSlug] = useState(modelSlug ?? cards[0]?.slug ?? "");
  const vehicle = findVehicle(vehicles, slug);
  return (
    <div className="min-w-0 space-y-4">
      <select value={slug} onChange={(event) => setSlug(event.target.value)} aria-label="Chọn mẫu xe" className="w-full min-w-0 max-w-full rounded-xl border px-3 py-2">
        {cards.map((card) => (
          <option key={card.slug} value={card.slug}>
            {card.name}
          </option>
        ))}
      </select>
      {vehicle ? <EditorialPanel vehicle={vehicle} /> : <p className="text-sm text-slate-500">Chọn một mẫu đang mở bán.</p>}
    </div>
  );
}

function TechPanel({ techId }: { techId: string | null }) {
  const [id, setId] = useState(techId ?? TECHNOLOGIES[0].id);
  const tech = TECHNOLOGIES.find((item) => item.id === id) ?? TECHNOLOGIES[0];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {TECHNOLOGIES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === tech.id}
            onClick={() => setId(item.id)}
            className={item.id === tech.id ? "rounded-full bg-slate-950 px-3 py-1.5 text-xs text-white" : "rounded-full border px-3 py-1.5 text-xs"}
          >
            {item.label}
          </button>
        ))}
      </div>
      <h3 className="font-display text-3xl">{tech.label}</h3>
      <p className="max-w-2xl text-sm font-medium leading-7 text-slate-800">{tech.summary}</p>
      <p className="max-w-2xl text-sm leading-7 text-slate-600">{tech.description}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {tech.highlights.map((highlight) => (
          <li key={highlight} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700">
            {highlight}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-4">
        <Link href="/charging" className="inline-flex text-sm font-semibold text-[#0066CC]">
          Mạng sạc VIETCHARGE
        </Link>
        <Link href="/vehicles" className="inline-flex text-sm font-semibold text-[#0066CC]">
          Xem trang bị theo từng mẫu xe
        </Link>
      </div>
    </div>
  );
}
