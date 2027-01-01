"use client";

import { Suspense, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  BadgeCheck,
  BellOff,
  Car,
  Copy,
  Gift,
  Loader2,
  LockKeyhole,
  ParkingCircle,
  Pencil,
  Printer,
  Share2,
  Star,
  Tag,
  Trash2,
  Wrench,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { ReviewEditForm } from "@/components/reviews/ReviewEditForm";
import { ReviewDeleteConfirm } from "@/components/reviews/ReviewDeleteConfirm";
import { StarRating } from "@/components/reviews/StarRating";
import { formatReviewDateVi, reviewMutationErrorMessageVi } from "@/components/reviews/review-utils";
import type { OwnedReviewListItem, OwnedReviewResponse } from "@/components/reviews/review-types";
import {
  FinanceSummaryCard,
  FinanceSummaryCardSkeleton,
  type FinanceSummary,
} from "@/components/customer/FinanceSummaryCard";
import { useAuth } from "@/hooks/useAuth";
import { ApiError, apiFetch, type Vehicle } from "@/lib/api";
import { formatVND } from "@/lib/formatters";
import { getCarImage, getDisplayColorName, getDisplayVehicleName } from "@/lib/car-assets";
import { RoleConsultGate } from "@/components/consult/RoleConsultGate";
import { SavedVehicles } from "@/components/customer/SavedVehicles";
import { LoyaltyPanel } from "@/components/customer/LoyaltyPanel";
import { CustomerOverviewSummary } from "@/components/customer/CustomerOverviewSummary";
import { EmailPreferences } from "@/components/customer/EmailPreferences";
import { OrderTimeline } from "@/components/customer/OrderTimeline";
import { OrderDetailDialog } from "@/components/orders/OrderDetailDialog";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import {
  NOTIFICATIONS_PAGE_SIZE,
  normalizeNotificationPage,
  type NotificationPageMeta,
} from "@/lib/lifecycle-ui";
import { DELIVERY_MODE_LABEL, formatHomeAddress, type TestDriveDeliveryMode } from "@/lib/test-drive-home";
import {
  canCancelServiceAppointment,
  formatServiceDayVi,
  serviceStatusMeta,
  serviceTypeLabelVi,
} from "@/components/service/service-meta";

interface OrderItem {
  id: string;
  amountVnd?: string;
  discountVnd?: string;
  campaignCode?: string | null;
  depositVnd: string;
  status: string;
  createdAt: string;
  quote: {
    totalVnd: string;
    config?: {
      trimId?: string;
      colorId?: string | null;
      optionIds?: string[];
      province?: string;
      promotionCode?: string | null;
    } | null;
    snapshot?: {
      configuration?: {
        trimId?: string;
        trimName?: string | null;
        modelName?: string | null;
        colorId?: string | null;
        colorName?: string | null;
        optionIds?: string[];
      } | null;
    } | null;
  };
  dealer?: {
    name: string;
    address: string;
    phone?: string | null;
  };
  payments?: Array<{
    id: string;
    status: string;
    amountVnd?: string;
  }>;
  refunds?: Array<{
    id: string;
    amountVnd: string;
    status: string;
    reason?: string | null;
  }>;
}

interface TestDriveBooking {
  id: string;
  modelSlug: string;
  status: string;
  createdAt: string;
  /** Absent on rows created before home delivery existed — treat as AT_DEALER. */
  deliveryMode?: string;
  homeAddress?: string | null;
  homeWard?: string | null;
  homeDistrict?: string | null;
  homeCity?: string | null;
  dealer: {
    name: string;
    address: string;
  };
  slot: {
    date: string;
    startTime: string;
  };
}

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  readAt?: string | null;
  href?: string | null;
  createdAt: string;
}

/** Row of GET /me/service-bookings (dealer + slot included server-side). */
interface ServiceBookingItem {
  id: string;
  serviceType: string;
  vehiclePlate: string;
  modelSlug: string;
  status: string;
  note?: string | null;
  scheduledAt: string;
  createdAt: string;
  dealer: {
    name: string;
    address: string;
    phone?: string | null;
  };
  slot: {
    date: string;
    startTime: string;
  };
}

/** Row of GET /me/trade-in-requests (dealer summary included server-side). */
interface TradeInRequestItem {
  id: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate?: string | null;
  conditionNotes?: string | null;
  photos?: string[];
  status: string;
  offerVnd?: string | null;
  offerNote?: string | null;
  rejectionReason?: string | null;
  appliedOrderId?: string | null;
  createdAt: string;
  updatedAt?: string;
  dealer?: {
    id: string;
    name: string;
    province: string;
    city: string;
  } | null;
}

/** Row of GET /me/referral; referee identity is already masked server-side. */
interface ReferralItem {
  id: string;
  status: string;
  code: string;
  rewardType: string;
  rewardVnd: string;
  refereeDisplayName: string;
  createdAt: string;
  qualifiedAt?: string | null;
  rewardedAt?: string | null;
  cancelledAt?: string | null;
}

interface ReferralSummary {
  referralCode: string;
  rewardType: "CREDIT";
  rewardVndPerSide: string;
  stats: {
    invited: number;
    pending: number;
    qualified: number;
    rewarded: number;
    cancelled: number;
  };
  referrals: ReferralItem[];
}

const ORDER_STATUS_STYLE: Record<string, { label: string; badgeClass: string; dotClass?: string }> = {
  PENDING_DEPOSIT: {
    label: "Chờ thanh toán cọc",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  DEPOSIT_PAID: {
    label: "Đã đặt cọc thành công",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500 animate-pulse",
  },
  ALLOCATED: {
    label: "Đã gán xe & số khung VIN",
    badgeClass: "bg-blue-50 text-[#0066CC] border-blue-200",
    dotClass: "bg-[#0066CC]",
  },
  DELIVERED: {
    label: "Đã bàn giao xe",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-300",
  },
  CANCELLED: {
    label: "Đã hủy đơn",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
};

const REFUND_STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Đang yêu cầu hoàn tiền",
  PROCESSED: "Đã hoàn tiền",
};

const TEST_DRIVE_STATUS_LABEL: Record<string, string> = {
  CONFIRMED: "Đã xác nhận",
  CANCELLED: "Đã hủy",
};

const TRADE_IN_STATUS_STYLE: Record<string, { label: string; badgeClass: string }> = {
  SUBMITTED: {
    label: "Đã gửi",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  REVIEWING: {
    label: "Đang thẩm định",
    badgeClass: "bg-blue-50 text-[#0066CC] border-blue-200",
  },
  OFFERED: {
    label: "Có báo giá",
    badgeClass: "bg-cyan-50 text-cyan-700 border-cyan-200",
  },
  ACCEPTED: {
    label: "Đã chấp nhận",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  REJECTED: {
    label: "Từ chối",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
  CANCELLED: {
    label: "Đã hủy",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

const REFERRAL_STATUS_STYLE: Record<string, { label: string; badgeClass: string }> = {
  PENDING: {
    label: "Chờ đặt cọc",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  QUALIFIED: {
    label: "Đủ điều kiện",
    badgeClass: "bg-blue-50 text-[#0066CC] border-blue-200",
  },
  REWARDED: {
    label: "Đã thưởng",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  CANCELLED: {
    label: "Đã hủy",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
  },
};

const REVIEW_STATUS_STYLE: Record<string, { label: string; badgeClass: string }> = {
  PUBLISHED: {
    label: "Đang hiển thị",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  HIDDEN: {
    label: "Đang ẩn",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

type CustomerTab = "orders" | "testdrives" | "service" | "tradein" | "referral" | "reviews" | "notifications" | "club";

const CUSTOMER_TABS: readonly CustomerTab[] = [
  "orders",
  "testdrives",
  "service",
  "tradein",
  "referral",
  "reviews",
  "notifications",
  "club",
];

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";

/**
 * Keeps the active tab in sync with the ?tab= query param. Unlike the old
 * mount-only window.location read, useSearchParams re-fires on in-place
 * client navigation — so deep links like /me?tab=notifications from the
 * header bell work even when the customer is already on /me. Wrapped in
 * Suspense by the page as required for prerendering.
 */
function TabParamSync({ onTab }: { onTab: (tab: CustomerTab) => void }) {
  const searchParams = useSearchParams();
  useEffect(() => {
    const raw = searchParams.get("tab");
    const normalized = raw === "vinclub" ? "club" : raw;
    if (normalized && (CUSTOMER_TABS as readonly string[]).includes(normalized)) {
      onTab(normalized as CustomerTab);
    } else if (!normalized) {
      // Landing on plain /me is the default orders surface — e.g. the
      // "Đơn đặt cọc của tôi" entry in the header account menu.
      onTab("orders");
    }
  }, [searchParams, onTab]);
  return null;
}

/** Focusable targets used for the dialog Tab loop; disabled controls are skipped. */
const DIALOG_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** Omit for a read-only overlay such as the deposit certificate. */
  cancelLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  tone?: "danger" | "neutral";
  /** Optional line rendered above the title (certificate masthead). */
  eyebrow?: ReactNode;
  /** Optional line rendered under the title (certificate reference number). */
  caption?: ReactNode;
  headerClassName?: string;
  titleClassName?: string;
  bodyClassName?: string;
  /** Content rendered between the body and the footer (e.g. an optional input). */
  details?: ReactNode;
  footerClassName?: string;
  panelClassName?: string;
  confirmClassName?: string;
  /** Extra footer control rendered before cancel/confirm (certificate print). */
  footerStart?: ReactNode;
  showCloseIcon?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

/**
 * Vietnamese confirm dialog shared by the four /me overlays (deposit
 * certificate, cancel order, cancel service booking, trade-in action). It
 * carries the behaviour the fake overlays lacked: real dialog semantics, Escape
 * and backdrop close while not busy, focus into the safe action on open, focus
 * back to the trigger on close, and a Tab loop that keeps the page behind
 * unreachable.
 */
function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  busy = false,
  busyLabel,
  tone = "danger",
  eyebrow,
  caption,
  headerClassName,
  titleClassName = "text-base font-extrabold text-slate-900",
  bodyClassName,
  details,
  footerClassName = "flex justify-end gap-2 pt-2",
  panelClassName = "bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4",
  confirmClassName,
  footerStart,
  showCloseIcon = false,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  // Remember what opened the overlay so keyboard focus can return to it instead
  // of dropping back at the top of the page, and move focus to the safe action.
  // The opener must be read BEFORE anything focuses the dialog: React applies
  // `autoFocus` during the commit phase, i.e. before any effect here could run,
  // which would capture the dialog's own button and make the restore dead code.
  useEffect(() => {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const initial = panelRef.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panelRef.current;
    initial?.focus();
    return () => {
      const trigger = triggerRef.current;
      if (trigger && trigger.isConnected) trigger.focus();
    };
  }, []);

  // Escape is a document-level affordance: focus can sit on the overlay or on
  // body (clicked text) and the dialog must still close.
  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [busy, onClose]);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const focusables = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(DIALOG_FOCUSABLE_SELECTOR) ?? []).filter(
      (node) => node.offsetParent !== null || node === document.activeElement,
    );
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (!panelRef.current?.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const confirmButtonClass =
    confirmClassName ??
    (tone === "danger"
      ? "px-4 py-2 rounded-full text-xs font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 cursor-pointer"
      : "px-4 py-2 rounded-full text-xs font-semibold bg-slate-950 hover:bg-[#0066CC] text-white disabled:opacity-50 cursor-pointer");

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className={panelClassName}
        onKeyDown={handleKeyDown}
      >
        {showCloseIcon && (
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="absolute top-4 right-4 inline-flex min-h-11 min-w-11 items-center justify-center text-slate-500 hover:text-slate-700 p-2 cursor-pointer disabled:opacity-50"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        )}
        <div className={headerClassName}>
          {eyebrow}
          <h2 id={titleId} className={titleClassName}>
            {title}
          </h2>
          {caption}
        </div>
        <div id={descriptionId} className={bodyClassName}>
          {description}
        </div>
        {details}
        <div className={footerClassName}>
          {footerStart}
          {cancelLabel ? (
            <button
              type="button"
              data-autofocus
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {cancelLabel}
            </button>
          ) : null}
          <button
            type="button"
            data-autofocus={cancelLabel ? undefined : true}
            disabled={busy}
            onClick={onConfirm}
            className={confirmButtonClass}
          >
            {busy ? busyLabel ?? confirmLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CustomerPortalPage() {
  const { user, token, isLoggedIn, logout, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<CustomerTab>("orders");
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [testDrives, setTestDrives] = useState<TestDriveBooking[]>([]);
  const [serviceBookings, setServiceBookings] = useState<ServiceBookingItem[]>([]);
  const [tradeIns, setTradeIns] = useState<TradeInRequestItem[]>([]);
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsPage, setNotificationsPage] = useState(1);
  const [notificationsMeta, setNotificationsMeta] = useState<NotificationPageMeta>({
    page: 1,
    limit: NOTIFICATIONS_PAGE_SIZE,
    total: 0,
    pages: 0,
  });
  const [notificationsUnreadCount, setNotificationsUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const [notificationsReloadKey, setNotificationsReloadKey] = useState(0);
  const [markAllReadBusy, setMarkAllReadBusy] = useState(false);
  const [markingNotificationIds, setMarkingNotificationIds] = useState<ReadonlySet<string>>(new Set());
  const markingNotificationIdsRef = useRef<Set<string>>(new Set());
  const markAllReadInFlightRef = useRef(false);
  const markAllReadRequestRef = useRef(0);
  const notificationsFetchVersionRef = useRef(0);
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const notificationsPageRef = useRef(notificationsPage);
  notificationsPageRef.current = notificationsPage;
  const [reviews, setReviews] = useState<OwnedReviewListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedOrderForCert, setSelectedOrderForCert] = useState<OrderItem | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<OrderItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelServiceTarget, setCancelServiceTarget] = useState<ServiceBookingItem | null>(null);
  const [cancelServiceBusy, setCancelServiceBusy] = useState(false);
  const [tradeInActionTarget, setTradeInActionTarget] = useState<{
    request: TradeInRequestItem;
    action: "cancel" | "accept";
  } | null>(null);
  const [tradeInActionBusy, setTradeInActionBusy] = useState(false);
  // Deposit completion from the orders tab: one payment in flight at a time,
  // and the error is pinned to its order card so it never confuses another one.
  const [payingDepositOrderId, setPayingDepositOrderId] = useState<string | null>(null);
  const [depositPayError, setDepositPayError] = useState<{ orderId: string; message: string } | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [finance, setFinance] = useState<FinanceSummary | null>(null);
  // "API failed" must not look like "no data": each section tracks its own error
  // so a failed fetch renders a retry state instead of the empty state.
  const [ordersError, setOrdersError] = useState(false);
  const [testDrivesError, setTestDrivesError] = useState(false);
  const [serviceBookingsError, setServiceBookingsError] = useState(false);
  const [tradeInsError, setTradeInsError] = useState(false);
  const [referralError, setReferralError] = useState("");
  const [notificationsError, setNotificationsError] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);
  // One review at a time is edited inline inside its own card; delete is a
  // destructive edge and therefore goes through the shared confirm dialog.
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [deleteReviewTarget, setDeleteReviewTarget] = useState<OwnedReviewListItem | null>(null);
  const [deleteReviewBusy, setDeleteReviewBusy] = useState(false);
  const [deleteReviewError, setDeleteReviewError] = useState("");
  const [copiedReferral, setCopiedReferral] = useState<"code" | "share" | null>(null);
  // Same policy for the finance summary: a failed /me/finance fetch must not
  // silently hide the card — the customer sees the error and a retry instead.
  const [financeError, setFinanceError] = useState("");
  // Maps quote.snapshot.configuration.trimId -> vehicle slug via GET /vehicles,
  // so the ordered car is identified from server data, never a hardcoded slug.
  const [trimSlugMap, setTrimSlugMap] = useState<Record<string, string>>({});

  const tabButtonRefs = useRef<Partial<Record<CustomerTab, HTMLButtonElement | null>>>({});

  /** Quick action from the overview strip: switch tab and jump to the tablist. */
  function openOverviewTab(tab: CustomerTab) {
    setActiveTab(tab);
    document.getElementById("me-account-tabs")?.scrollIntoView({ block: "start" });
  }

  /**
   * Roving tabindex for the account section tablist: ArrowLeft/ArrowRight, Home
   * and End move the selection and the focus together, as a tablist should —
   * the colour change alone never told a keyboard user which section was open.
   */
  function onTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, key: CustomerTab) {
    const index = CUSTOMER_TABS.indexOf(key);
    let next: CustomerTab | undefined;
    if (event.key === "ArrowRight") next = CUSTOMER_TABS[(index + 1) % CUSTOMER_TABS.length];
    else if (event.key === "ArrowLeft") next = CUSTOMER_TABS[(index - 1 + CUSTOMER_TABS.length) % CUSTOMER_TABS.length];
    else if (event.key === "Home") next = CUSTOMER_TABS[0];
    else if (event.key === "End") next = CUSTOMER_TABS[CUSTOMER_TABS.length - 1];
    if (!next) return;
    event.preventDefault();
    setActiveTab(next);
    tabButtonRefs.current[next]?.focus();
  }

  function loadAll() {
    if (!token) return;
    // A rejected 401 means the stored token is dead: drop it so the page shows
    // the sign-in prompt instead of an empty dashboard that looks like no data.
    function onAuthFailure(err: unknown): void {
      if (err instanceof ApiError && err.status === 401) logout();
    }
    setLoading(true);
    setOrdersError(false);
    setTestDrivesError(false);
    setServiceBookingsError(false);
    setTradeInsError(false);
    setReferralError("");
    setReviewsError(false);
    setFinanceError("");
    Promise.all([
      apiFetch<OrderItem[]>("/orders", { token })
        .then((res) => setOrders(Array.isArray(res) ? res : []))
        .catch((err) => {
          onAuthFailure(err);
          setOrdersError(true);
        }),
      apiFetch<TestDriveBooking[]>("/me/test-drives", { token })
        .then((res) => setTestDrives(Array.isArray(res) ? res : []))
        .catch((err) => {
          onAuthFailure(err);
          setTestDrivesError(true);
        }),
      apiFetch<ServiceBookingItem[]>("/me/service-bookings", { token })
        .then((res) => setServiceBookings(Array.isArray(res) ? res : []))
        .catch((err) => {
          onAuthFailure(err);
          setServiceBookingsError(true);
        }),
      apiFetch<TradeInRequestItem[]>("/me/trade-in-requests", { token })
        .then((res) => setTradeIns(Array.isArray(res) ? res : []))
        .catch((err) => {
          onAuthFailure(err);
          setTradeInsError(true);
        }),
      apiFetch<ReferralSummary>("/me/referral", { token })
        .then((res) => setReferral(res && typeof res === "object" ? res : null))
        .catch((err) => {
          onAuthFailure(err);
          setReferralError(apiErrorMessageVi(err));
        }),
      apiFetch<FinanceSummary>("/me/finance", { token })
        .then((res) => setFinance(res && typeof res === "object" ? res : null))
        .catch((err) => {
          onAuthFailure(err);
          setFinance(null);
          setFinanceError(apiErrorMessageVi(err));
        }),
      apiFetch<OwnedReviewListItem[]>("/me/reviews", { token })
        .then((res) => setReviews(Array.isArray(res) ? res : []))
        .catch((err) => {
          onAuthFailure(err);
          setReviewsError(true);
        }),
      // Catalog lookup for trimId -> slug; failure only degrades labels to neutral text.
      apiFetch<{ data: Vehicle[] }>("/vehicles?limit=50")
        .then((res) => {
          const map: Record<string, string> = {};
          for (const v of res.data ?? []) {
            for (const trim of v.trims ?? []) {
              if (trim.id) map[trim.id] = v.slug;
            }
          }
          setTrimSlugMap(map);
        })
        .catch(() => setTrimSlugMap({})),
    ]).finally(() => setLoading(false));
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, logout]);

  useEffect(() => {
    setNotificationsPage(1);
    setNotificationsMeta({ page: 1, limit: NOTIFICATIONS_PAGE_SIZE, total: 0, pages: 0 });
    setNotificationsUnreadCount(0);
    setNotifications([]);
    setNotificationsError(false);
    markingNotificationIdsRef.current.clear();
    setMarkingNotificationIds(new Set());
    markAllReadRequestRef.current += 1;
    markAllReadInFlightRef.current = false;
    setMarkAllReadBusy(false);
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let live = true;
    notificationsFetchVersionRef.current += 1;
    setNotificationsLoading(true);
    setNotificationsError(false);
    apiFetch<unknown>(`/me/notifications?page=${notificationsPage}&limit=${NOTIFICATIONS_PAGE_SIZE}`, { token })
      .then((res) => {
        if (!live) return;
        const page = normalizeNotificationPage(res, notificationsPage, NOTIFICATIONS_PAGE_SIZE);
        setNotifications(page.rows);
        setNotificationsMeta(page.meta);
        setNotificationsUnreadCount(page.unreadCount);
        if (page.meta.page !== notificationsPage) setNotificationsPage(page.meta.page);
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof ApiError && err.status === 401) logout();
        setNotificationsError(true);
      })
      .finally(() => {
        if (live) setNotificationsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [token, logout, notificationsPage, notificationsReloadKey]);

  async function cancelTestDrive(id: string) {
    if (!token) return;
    setBanner(null);
    try {
      await apiFetch(`/test-drives/${id}/cancel`, { method: "POST", token });
      setTestDrives((prev) => prev.map((b) => (b.id === id ? { ...b, status: "CANCELLED" } : b)));
      setBanner({ type: "success", text: "Đã hủy lịch hẹn lái thử thành công." });
    } catch (e) {
      setBanner({
        type: "error",
        text: "Không thể hủy lịch hẹn. " + apiErrorMessageVi(e),
      });
    }
  }

  /**
   * Cancels a service appointment through the PATCH cancel endpoint. The
   * backend is the authority on the cancellable window (BOOKED/CONFIRMED and
   * still ahead of the appointment); a late cancel surfaces as a conflict
   * error in the banner instead of a fake success.
   */
  async function confirmCancelServiceBooking() {
    if (!token || !cancelServiceTarget) return;
    setCancelServiceBusy(true);
    setBanner(null);
    try {
      const updated = await apiFetch<ServiceBookingItem>(`/service-bookings/${cancelServiceTarget.id}/cancel`, {
        method: "PATCH",
        token,
      });
      setServiceBookings((prev) =>
        prev.map((b) => (b.id === cancelServiceTarget.id ? { ...b, status: updated.status ?? "CANCELLED" } : b)),
      );
      setBanner({ type: "success", text: "Đã hủy lịch bảo dưỡng thành công." });
      setCancelServiceTarget(null);
    } catch (e) {
      setBanner({
        type: "error",
        text: "Không thể hủy lịch bảo dưỡng. " + apiErrorMessageVi(e),
      });
    } finally {
      setCancelServiceBusy(false);
    }
  }

  /**
   * Applies the customer-owned trade-in edge returned by the API. The row is
   * replaced with the server response so a concurrent staff transition never
   * becomes a fake client-side state.
   */
  async function confirmTradeInAction() {
    if (!token || !tradeInActionTarget) return;
    const { request, action } = tradeInActionTarget;
    setTradeInActionBusy(true);
    setBanner(null);
    try {
      const updated = await apiFetch<TradeInRequestItem>(`/trade-in-requests/${request.id}/${action}`, {
        method: "POST",
        token,
      });
      setTradeIns((prev) => prev.map((item) => (item.id === request.id ? updated : item)));
      setBanner({
        type: "success",
        text:
          action === "accept"
            ? "Đã chấp nhận báo giá. Nhân viên sẽ liên hệ hoàn tất thủ tục."
            : "Đã hủy yêu cầu thu cũ đổi mới.",
      });
      setTradeInActionTarget(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) logout();
      setBanner({
        type: "error",
        text:
          action === "accept"
            ? "Không thể chấp nhận báo giá. " + apiErrorMessageVi(e)
            : "Không thể hủy yêu cầu. " + apiErrorMessageVi(e),
      });
    } finally {
      setTradeInActionBusy(false);
    }
  }

  async function confirmCancelOrder() {
    if (!token || !cancelOrderTarget) return;
    setCancelBusy(true);
    setBanner(null);
    try {
      const updated = await apiFetch<OrderItem>(`/orders/${cancelOrderTarget.id}/cancel`, {
        method: "POST",
        token,
        body: JSON.stringify(cancelReason.trim() ? { reason: cancelReason.trim() } : {}),
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === cancelOrderTarget.id ? { ...o, status: updated.status, refunds: updated.refunds ?? o.refunds } : o,
        ),
      );
      setBanner({
        type: "success",
        text: "Đã hủy đơn hàng. Nếu bạn đã thanh toán cọc, yêu cầu hoàn tiền đã được gửi tới bộ phận tài chính.",
      });
      setCancelOrderTarget(null);
      setCancelReason("");
    } catch (e) {
      setBanner({
        type: "error",
        text: "Không thể hủy đơn hàng. " + apiErrorMessageVi(e),
      });
    } finally {
      setCancelBusy(false);
    }
  }

  /**
   * Completes the deposit for a PENDING_DEPOSIT order straight from the orders
   * tab, reusing the exact same mock-checkout endpoint and semantics as the
   * checkout page (server validates ownership and order state; a late capture
   * on a cancelled order is reflected through the returned orderStatus).
   */
  async function payDeposit(order: OrderItem) {
    if (!token) return;
    const payment = order.payments?.find((p) => p.status === "CREATED") ?? order.payments?.[0];
    if (!payment?.id) return;
    setPayingDepositOrderId(order.id);
    setDepositPayError(null);
    setBanner(null);
    try {
      const result = await apiFetch<{ orderStatus?: string; alreadyPaid?: boolean }>(`/payments/${payment.id}/mock-pay`, {
        method: "POST",
        token,
      });
      const nextStatus = result.orderStatus ?? (result.alreadyPaid ? "DEPOSIT_PAID" : order.status);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                status: nextStatus,
                payments: o.payments?.map((p) =>
                  p.id === payment.id && nextStatus === "DEPOSIT_PAID" ? { ...p, status: "SUCCEEDED" } : p,
                ),
              }
            : o,
        ),
      );
      if (nextStatus === "DEPOSIT_PAID") {
        setBanner({ type: "success", text: "Thanh toán cọc thành công. Đơn hàng của bạn đã được ghi nhận và đang chờ showroom xác nhận." });
      } else {
        // e.g. a late capture on an order that was already cancelled: the card
        // re-renders from the returned status, but the customer still needs the
        // outcome spelled out.
        setBanner({ type: "success", text: "Thanh toán đã được ghi nhận. Trạng thái đơn hàng đã được cập nhật." });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout();
      setDepositPayError({ orderId: order.id, message: apiErrorMessageVi(err) });
    } finally {
      setPayingDepositOrderId(null);
    }
  }

  async function markNotificationRead(id: string) {
    if (!token) return;
    if (markingNotificationIdsRef.current.has(id)) return;
    const row = notifications.find((n) => n.id === id);
    if (row && row.read) return;
    const requestToken = token;
    const requestPage = notificationsPage;
    const requestFetchVersion = notificationsFetchVersionRef.current;
    markingNotificationIdsRef.current.add(id);
    setMarkingNotificationIds((prev) => new Set(prev).add(id));
    try {
      await apiFetch(`/me/notifications/${id}/read`, { method: "POST", token });
      // Ignore stale responses after a page/session change or a newer inbox
      // fetch: the winning fetch already reflects server read state.
      if (
        tokenRef.current !== requestToken ||
        notificationsPageRef.current !== requestPage ||
        notificationsFetchVersionRef.current !== requestFetchVersion
      ) {
        return;
      }
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === id ? { ...n, read: true, readAt: n.readAt ?? new Date().toISOString() } : n,
        ),
      );
      if (row && !row.read) setNotificationsUnreadCount((count) => Math.max(0, count - 1));
    } catch {
      // ignore non-critical UI read error
    } finally {
      markingNotificationIdsRef.current.delete(id);
      setMarkingNotificationIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function markAllNotificationsRead() {
    if (!token || markAllReadInFlightRef.current) return;
    const requestToken = token;
    const requestId = ++markAllReadRequestRef.current;
    markAllReadInFlightRef.current = true;
    setMarkAllReadBusy(true);
    setBanner(null);
    try {
      const result = await apiFetch<{ updatedCount?: number; unreadCount?: number }>(
        "/me/notifications/read-all",
        { method: "POST", token },
      );
      if (tokenRef.current !== requestToken || markAllReadRequestRef.current !== requestId) return;
      const now = new Date().toISOString();
      setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true, readAt: n.readAt ?? now })));
      setNotificationsUnreadCount(typeof result?.unreadCount === "number" ? result.unreadCount : 0);
    } catch (e) {
      if (tokenRef.current !== requestToken || markAllReadRequestRef.current !== requestId) return;
      if (e instanceof ApiError && e.status === 401) logout();
      setBanner({ type: "error", text: "Không thể đánh dấu tất cả thông báo. " + apiErrorMessageVi(e) });
    } finally {
      if (markAllReadRequestRef.current === requestId) {
        markAllReadInFlightRef.current = false;
        setMarkAllReadBusy(false);
      }
    }
  }

  /**
   * Merges the PATCH response into the owned list. The update endpoint does
   * not embed the vehicle model, so the existing row keeps its vehicleModel —
   * everything else (including the unchanged moderation status) is server truth.
   */
  function handleReviewUpdated(updated: OwnedReviewResponse) {
    setReviews((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
    setEditingReviewId(null);
    setBanner({ type: "success", text: "Đã cập nhật đánh giá." });
  }

  function handleReviewAuthExpired() {
    setBanner(null);
    logout();
  }

  /** Owner hard delete behind the shared Vietnamese confirm dialog. The dialog
   * stays open with the server error inside when the edge fails, so retrying
   * never costs another click path. */
  async function confirmDeleteReview() {
    if (!token || !deleteReviewTarget) return;
    setDeleteReviewBusy(true);
    setDeleteReviewError("");
    setBanner(null);
    try {
      await apiFetch(`/reviews/${encodeURIComponent(deleteReviewTarget.id)}`, { method: "DELETE", token });
      setReviews((prev) => prev.filter((r) => r.id !== deleteReviewTarget.id));
      if (editingReviewId === deleteReviewTarget.id) setEditingReviewId(null);
      setBanner({ type: "success", text: "Đã xóa đánh giá." });
      setDeleteReviewTarget(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) logout();
      setDeleteReviewError(reviewMutationErrorMessageVi(e));
    } finally {
      setDeleteReviewBusy(false);
    }
  }

  async function copyReferralText(kind: "code" | "share", text: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        if (!copied) throw new Error("copy failed");
      }
      setCopiedReferral(kind);
      window.setTimeout(() => {
        setCopiedReferral((current) => (current === kind ? null : current));
      }, 2000);
    } catch {
      setBanner({ type: "error", text: "Không thể sao chép. Vui lòng sao chép thủ công." });
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAFAFA]">
        <div role="status" aria-live="polite" className="flex items-center gap-3 text-slate-500 text-xs font-semibold">
          <Loader2 className="w-5 h-5 animate-spin text-[#0066CC]" />
          <span>Đang tải thông tin tài khoản...</span>
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <main className="min-h-[80vh] flex items-center justify-center bg-[#FAFAFA] px-4 py-16">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-lg">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#0066CC] flex items-center justify-center mx-auto mb-4">
            <LockKeyhole className="w-8 h-8" />
          </div>
          <h1 className="font-display text-2xl font-medium text-slate-950 mb-2">Vui lòng đăng nhập Lạc Việt ID</h1>
          <p className="text-xs text-slate-500 mb-6 leading-relaxed">
            Đăng nhập để quản lý hợp đồng đặt cọc xe điện, lịch hẹn lái thử và các đặc quyền thành viên Lạc Việt Club.
          </p>
          <Link
            href="/login?next=/me"
            className="w-full inline-flex items-center justify-center bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3 px-6 rounded-full shadow transition-all"
          >
            Đăng nhập ngay
          </Link>
        </div>
      </main>
    );
  }

  const unreadCount = notificationsUnreadCount;
  const referralShareText = referral
    ? `Mã giới thiệu Lạc Việt EV của tôi: ${referral.referralCode}. Nhập mã này ở bước thanh toán đặt cọc trên Lạc Việt EV.`
    : "";

  return (
    <div className="min-h-screen bg-[#FAFAFA] pb-20">
      <Suspense fallback={null}>
        <TabParamSync onTab={setActiveTab} />
      </Suspense>
      <div className="bg-gradient-to-r from-[#0B0B0C] via-[#121826] to-[#0E2444] text-white">
        <div className="max-w-[1440px] mx-auto px-6 lg:px-16 py-12">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-white/10 backdrop-blur-md border border-[#C9C5BD]/30 flex items-center justify-center text-2xl font-bold text-[#F5F3EE] shadow-inner">
                {user?.name ? user.name[0].toUpperCase() : "L"}
              </div>
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="font-display text-2xl sm:text-3xl font-medium tracking-tight text-[#F5F3EE]">
                    {user?.name || "Khách hàng Lạc Việt EV"}
                  </h1>
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-[#C9C5BD] text-[#0B0B0C] px-2.5 py-0.5 rounded-full">
                    Lạc Việt Club Gold
                  </span>
                </div>
                <p className="text-xs text-[#C9C5BD] mt-1">{user?.email}</p>
                <div className="mt-2 flex items-center gap-4 text-[11px] text-slate-300">
                  <span>✓ Khách hàng Tiên Phong</span>
                  <span>•</span>
                  <span>Miễn phí sạc VIETCHARGE công cộng</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {user?.role === "SELLER" && (
                <Link
                  href="/seller"
                  className="bg-white/15 hover:bg-white/25 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/20 transition-all"
                >
                  Cổng Seller
                </Link>
              )}
              {(user?.role === "ADMIN" || user?.role === "DEALER_MANAGER") && (
                <Link
                  href="/admin"
                  className="bg-white/15 hover:bg-white/25 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/20 transition-all"
                >
                  Bảng điều hành Admin
                </Link>
              )}
              <Link
                href="/me/stats"
                className={`bg-white/15 hover:bg-white/25 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/20 transition-all inline-flex min-h-11 items-center justify-center ${FOCUS_RING}`}
              >
                Thống kê của tôi
              </Link>
              <Link
                href="/service"
                className="bg-white/15 hover:bg-white/25 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/20 transition-all"
              >
                Đặt lịch bảo dưỡng
              </Link>
              <Link
                href="/me?tab=referral"
                onClick={() => setActiveTab("referral")}
                className="bg-white/15 hover:bg-white/25 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/20 transition-all"
              >
                Giới thiệu bạn bè
              </Link>
              <Link
                href="/configurator"
                className="bg-[#C9C5BD] text-[#0B0B0C] hover:bg-[#F5F3EE] text-xs font-semibold px-5 py-2 rounded-full shadow transition-all"
              >
                + Đặt cọc thêm xe
              </Link>
              <button
                type="button"
                onClick={logout}
                className="bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-4 py-2 rounded-full border border-white/20 transition-all cursor-pointer"
              >
                Đăng xuất
              </button>
            </div>
          </div>

          <div id="me-account-tabs" role="tablist" aria-label="Mục tài khoản" className="flex flex-wrap items-center gap-2 mt-8 border-t border-white/10 pt-4">
            <button
              type="button"
              role="tab"
              id="me-tab-orders"
              aria-selected={activeTab === "orders"}
              aria-controls="me-panel-orders"
              tabIndex={activeTab === "orders" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.orders = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "orders")}
              onClick={() => setActiveTab("orders")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "orders" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Đơn hàng đặt cọc ({orders.length})
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-testdrives"
              aria-selected={activeTab === "testdrives"}
              aria-controls="me-panel-testdrives"
              tabIndex={activeTab === "testdrives" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.testdrives = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "testdrives")}
              onClick={() => setActiveTab("testdrives")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "testdrives" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Lịch hẹn lái thử ({testDrives.length})
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-service"
              aria-selected={activeTab === "service"}
              aria-controls="me-panel-service"
              tabIndex={activeTab === "service" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.service = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "service")}
              onClick={() => setActiveTab("service")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "service" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Bảo dưỡng ({serviceBookings.length})
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-tradein"
              aria-selected={activeTab === "tradein"}
              aria-controls="me-panel-tradein"
              tabIndex={activeTab === "tradein" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.tradein = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "tradein")}
              onClick={() => setActiveTab("tradein")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "tradein" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Thu cũ đổi mới ({tradeIns.length})
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-referral"
              aria-selected={activeTab === "referral"}
              aria-controls="me-panel-referral"
              tabIndex={activeTab === "referral" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.referral = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "referral")}
              onClick={() => setActiveTab("referral")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "referral" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Giới thiệu bạn bè
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-reviews"
              aria-selected={activeTab === "reviews"}
              aria-controls="me-panel-reviews"
              tabIndex={activeTab === "reviews" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.reviews = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "reviews")}
              onClick={() => setActiveTab("reviews")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "reviews" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Đánh giá của tôi ({reviews.length})
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-notifications"
              aria-selected={activeTab === "notifications"}
              aria-controls="me-panel-notifications"
              tabIndex={activeTab === "notifications" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.notifications = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "notifications")}
              onClick={() => setActiveTab("notifications")}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "notifications" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              <span>Thông báo ({notificationsMeta.total})</span>
              {unreadCount > 0 && (
                <span className="bg-rose-600 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              id="me-tab-club"
              aria-selected={activeTab === "club"}
              aria-controls="me-panel-club"
              tabIndex={activeTab === "club" ? 0 : -1}
              ref={(node) => {
                tabButtonRefs.current.club = node;
              }}
              onKeyDown={(event) => onTabKeyDown(event, "club")}
              onClick={() => setActiveTab("club")}
              className={`inline-flex min-h-11 items-center justify-center px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${FOCUS_RING} ${
                activeTab === "club" ? "bg-white text-slate-950 shadow" : "text-slate-300 hover:bg-white/10"
              }`}
            >
              Đặc quyền Thành viên
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-[1440px] mx-auto px-6 lg:px-16 mt-8 space-y-6">
        {banner && (
          <div
            role={banner.type === "success" ? "status" : "alert"}
            className={`rounded-2xl border p-4 text-xs font-semibold flex items-center justify-between ${
              banner.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              aria-label="Đóng thông báo"
              onClick={() => setBanner(null)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center -m-2 p-2 text-slate-500 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <CustomerOverviewSummary
          orders={orders}
          testDrives={testDrives}
          serviceBookings={serviceBookings}
          finance={finance}
          errors={{
            orders: ordersError,
            testDrives: testDrivesError,
            serviceBookings: serviceBookingsError,
            finance: Boolean(financeError),
          }}
          loading={loading}
          onRetry={loadAll}
          onOpenTab={openOverviewTab}
        />

        <SavedVehicles token={token} />

        <RoleConsultGate
          title="Tư vấn đơn của tôi"
          detail="Chỉ dùng đơn, cọc, báo giá và lịch lái thử của tài khoản này."
          endpoint="/consult/buyer"
          prompts={["Tôi còn phải cọc bao nhiêu?", "Lịch lái thử của tôi", "Bước tiếp theo với đơn đang mở"]}
        />

        {loading && !finance && !financeError ? (
          <FinanceSummaryCardSkeleton />
        ) : financeError ? (
          <div role="alert" className="bg-white rounded-2xl border border-red-200 p-5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold text-red-700">
              Không tải được tổng quan tài chính. {financeError}
            </p>
            <button
              type="button"
              onClick={loadAll}
              className="rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : finance ? (
          <FinanceSummaryCard finance={finance} />
        ) : null}

        <LoyaltyPanel token={token} />

        {loading ? (
          <div
            role="tabpanel"
            id={`me-panel-${activeTab}`}
            aria-labelledby={`me-tab-${activeTab}`}
            tabIndex={0}
            aria-busy="true"
          >
            <div role="status" aria-live="polite" className="bg-white rounded-3xl p-12 text-center border border-slate-200">
              <Loader2 className="w-8 h-8 animate-spin text-[#0066CC] mx-auto" />
              <p className="text-xs text-slate-500 mt-2">Đang đồng bộ dữ liệu hợp đồng...</p>
            </div>
          </div>
        ) : activeTab === "orders" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0} className="space-y-6">
            {ordersError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Không kết nối được tới máy chủ để lấy danh sách đơn hàng của bạn.
                </p>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : orders.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <Car className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Chưa có đơn hàng đặt cọc nào</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Hãy chọn mẫu xe ưng ý và tiến hành đặt cọc để nhận ưu đãi tiên phong từ Lạc Việt EV.
                </p>
                <Link
                  href="/configurator"
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors inline-block"
                >
                  Cấu hình &amp; Đặt cọc ngay
                </Link>
              </div>
            ) : (
              orders.map((order) => {
                // The API stores the priced configuration in quote.snapshot.configuration;
                // the vehicle slug is derived from trimId via the catalog, never hardcoded.
                const configuration = order.quote?.snapshot?.configuration;
                const slug = configuration?.trimId ? trimSlugMap[configuration.trimId] : undefined;
                const rawName = configuration?.modelName || "Xe điện Lạc Việt";
                const carName = slug ? getDisplayVehicleName(slug, rawName) : rawName;
                const trimName = configuration?.trimName || "Tiêu chuẩn";
                const colorName = getDisplayColorName(configuration?.colorName);
                const badge = ORDER_STATUS_STYLE[order.status] ?? {
                  // Unknown future statuses degrade to a Vietnamese generic —
                  // never render the raw API enum code customer-facing.
                  label: "Đang xử lý",
                  badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                };
                const canCancel = ["PENDING_DEPOSIT", "DEPOSIT_PAID", "ALLOCATED"].includes(order.status);
                // The deposit payment row is created with the order and stays
                // CREATED until paid; only then can the timeline offer the CTA.
                const depositPayment =
                  order.payments?.find((payment) => payment.status === "CREATED") ?? order.payments?.[0] ?? null;

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm hover:border-[#0066CC]/40 transition-all"
                  >
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-4 mb-4 border-b border-slate-100 gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Mã hợp đồng: {order.id}
                        </span>
                        <p className="text-xs text-slate-500">
                          Ngày đặt cọc: {new Date(order.createdAt).toLocaleDateString("vi-VN")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border ${badge.badgeClass}`}
                        >
                          {badge.dotClass && <span className={`w-2 h-2 rounded-full ${badge.dotClass}`} />}
                          {badge.label}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                      <div className="lg:col-span-3 aspect-[16/9] w-full rounded-2xl bg-white border border-slate-100 p-2 flex items-center justify-center">
                        <img src={getCarImage(slug ?? "")} alt={carName} className="max-h-full max-w-full object-contain" />
                      </div>

                      <div className="lg:col-span-5 space-y-2">
                        <h2 className="font-display text-2xl font-medium text-slate-950">{carName}</h2>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span className="font-semibold bg-slate-100 px-2.5 py-0.5 rounded-full">
                            Phiên bản: {trimName}
                          </span>
                          <span>•</span>
                          <span>Màu: {colorName}</span>
                        </div>
                        {order.dealer && (
                          <p className="text-xs text-slate-500">
                            Showroom nhận xe: <strong>{order.dealer.name}</strong>
                            {order.dealer.phone && (
                              <>
                                {" "}
                                — Hotline:{" "}
                                <a
                                  href={`tel:${order.dealer.phone.replace(/[^0-9+]/g, "")}`}
                                  className="font-semibold text-[#0066CC] hover:underline"
                                >
                                  {order.dealer.phone}
                                </a>
                              </>
                            )}
                          </p>
                        )}
                        {order.refunds && order.refunds.length > 0 && (
                          <div className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                            Hoàn cọc {formatVND(order.refunds[0].amountVnd)}: <strong>{REFUND_STATUS_LABEL[order.refunds[0].status] ?? "Đang xử lý"}</strong>
                          </div>
                        )}
                      </div>

                      <div className="lg:col-span-4 bg-[#FAFAFA] p-4 rounded-2xl text-xs space-y-2 border border-slate-100">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Giá trị xe dự toán:</span>
                          <span className="font-bold text-slate-800">{formatVND(order.quote.totalVnd)}</span>
                        </div>
                        {Number(order.discountVnd ?? 0) > 0 && (
                          <div className="flex justify-between text-emerald-700">
                            <span>Ưu đãi đã áp dụng:</span>
                            <span className="font-bold">-{formatVND(order.discountVnd!)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-[#0066CC] font-extrabold">
                          <span>Tiền đặt cọc (10%):</span>
                          <span>{formatVND(order.depositVnd)}</span>
                        </div>

                        <div className="flex flex-wrap gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderForCert(order)}
                            className="flex-1 bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-2 px-3 rounded-full transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <BadgeCheck className="w-3.5 h-3.5" />
                            <span>Xem chứng nhận</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDetailOrderId(order.id)}
                            className="flex-1 min-h-11 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold py-2 px-3 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            Xem chi tiết
                          </button>
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelOrderTarget(order);
                                setCancelReason("");
                              }}
                              className="px-3.5 py-2 border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold rounded-full transition-colors cursor-pointer"
                            >
                              Hủy đơn
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 pt-6 border-t border-slate-100">
                      <OrderTimeline
                        status={order.status}
                        createdAt={order.createdAt}
                        depositVnd={order.depositVnd}
                        depositPaymentId={depositPayment?.id ?? null}
                        paying={payingDepositOrderId === order.id}
                        payError={depositPayError?.orderId === order.id ? depositPayError.message : null}
                        onPayDeposit={() => void payDeposit(order)}
                        refunds={order.refunds}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : activeTab === "testdrives" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0}>
            {testDrivesError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Không kết nối được tới máy chủ để lấy lịch hẹn lái thử của bạn.
                </p>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : testDrives.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <Car className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Chưa có lịch hẹn lái thử nào</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Đăng ký lái thử miễn phí tại Showroom để trực tiếp cầm lái các dòng xe điện Lạc Việt EV.
                </p>
                <Link
                  href="/test-drive"
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors inline-block"
                >
                  Đăng ký lái thử ngay
                </Link>
                <p className="text-[11px] text-slate-500 mt-4">
                  Xe của bạn cần bảo dưỡng?{" "}
                  <Link href="/service" className="font-semibold text-[#0066CC] hover:underline">
                    Đặt lịch bảo dưỡng tại đây
                  </Link>
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {testDrives.map((booking) => {
                  const mode: TestDriveDeliveryMode = booking.deliveryMode === "AT_HOME" ? "AT_HOME" : "AT_DEALER";
                  const homeLine =
                    mode === "AT_HOME"
                      ? formatHomeAddress({
                          homeAddress: booking.homeAddress ?? "",
                          homeWard: booking.homeWard ?? "",
                          homeDistrict: booking.homeDistrict ?? "",
                          homeCity: booking.homeCity ?? "",
                        })
                      : "";
                  return (
                  <div
                    key={booking.id}
                    className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex justify-between items-start mb-3">
                        <span className="text-xs font-bold text-[#0066CC] uppercase tracking-wider">
                          Mẫu xe: {getDisplayVehicleName(booking.modelSlug, booking.modelSlug.toUpperCase())}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border bg-blue-50 text-[#0066CC] border-blue-200">
                            {DELIVERY_MODE_LABEL[mode]}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                              booking.status === "CONFIRMED"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-slate-100 text-slate-500 border-slate-200"
                            }`}
                          >
                            {TEST_DRIVE_STATUS_LABEL[booking.status] ?? "Đang xử lý"}
                          </span>
                        </span>
                      </div>

                      <h2 className="text-sm font-bold text-slate-900 mb-1">{booking.dealer?.name}</h2>
                      <p className="text-xs text-slate-500 mb-4">{booking.dealer?.address}</p>

                      <div className="p-3.5 bg-[#FAFAFA] rounded-2xl text-xs space-y-1 mb-4 border border-slate-100">
                        <p>
                          Ngày hẹn: <strong>{new Date(booking.slot?.date).toLocaleDateString("vi-VN")}</strong>
                        </p>
                        <p>
                          Khung giờ: <strong>{booking.slot?.startTime}</strong>
                        </p>
                        {mode === "AT_HOME" && homeLine && (
                          <p>
                            Địa chỉ nhận xe: <strong>{homeLine}</strong>
                          </p>
                        )}
                        {mode === "AT_HOME" && booking.status === "CONFIRMED" && (
                          <p className="text-slate-500">Nhân viên sẽ liên hệ xác nhận thời gian và khu vực phục vụ.</p>
                        )}
                      </div>
                    </div>

                    {booking.status === "CONFIRMED" && (
                      <button
                        type="button"
                        onClick={() => void cancelTestDrive(booking.id)}
                        className="text-xs text-red-700 hover:text-red-700 font-semibold border border-red-200 hover:bg-red-50 py-2 rounded-full transition-colors cursor-pointer"
                      >
                        Hủy lịch hẹn này
                      </button>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === "service" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0}>
            {serviceBookingsError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Không kết nối được tới máy chủ để lấy lịch bảo dưỡng của bạn.
                </p>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : serviceBookings.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <Wrench className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Chưa có lịch bảo dưỡng nào</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Đặt lịch bảo dưỡng, kiểm tra pin hoặc cập nhật phần mềm tại xưởng dịch vụ Lạc Việt EV gần bạn.
                </p>
                <Link
                  href="/service"
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors inline-block"
                >
                  Đặt lịch bảo dưỡng ngay
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {serviceBookings.map((booking) => {
                  const statusMeta = serviceStatusMeta(booking.status);
                  const cancellable = canCancelServiceAppointment(booking.status, booking.scheduledAt);
                  return (
                    <div
                      key={booking.id}
                      className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-start mb-3 gap-2">
                          <span className="text-xs font-bold text-[#0066CC] uppercase tracking-wider">
                            {serviceTypeLabelVi(booking.serviceType)}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>

                        <h2 className="text-sm font-bold text-slate-900 mb-1">{booking.dealer?.name}</h2>
                        <p className="text-xs text-slate-500 mb-4">{booking.dealer?.address}</p>

                        <div className="p-3.5 bg-[#FAFAFA] rounded-2xl text-xs space-y-1 mb-4 border border-slate-100">
                          <p>
                            Xe:{" "}
                            <strong>
                              {getDisplayVehicleName(booking.modelSlug, booking.modelSlug.toUpperCase())}
                            </strong>{" "}
                            — <strong className="font-mono">{booking.vehiclePlate}</strong>
                          </p>
                          <p>
                            Ngày hẹn: <strong>{formatServiceDayVi(booking.slot?.date ?? "")}</strong>
                          </p>
                          <p>
                            Khung giờ: <strong>{booking.slot?.startTime}</strong>
                          </p>
                          {booking.note && (
                            <p className="text-slate-500">
                              Ghi chú: <em>{booking.note}</em>
                            </p>
                          )}
                        </div>
                      </div>

                      {cancellable && (
                        <button
                          type="button"
                          onClick={() => setCancelServiceTarget(booking)}
                          className="text-xs text-red-700 hover:text-red-700 font-semibold border border-red-200 hover:bg-red-50 py-2 rounded-full transition-colors cursor-pointer"
                        >
                          Hủy lịch bảo dưỡng này
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === "tradein" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0}>
            {tradeInsError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Không kết nối được tới máy chủ để lấy yêu cầu thu cũ đổi mới của bạn.
                </p>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : tradeIns.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <ArrowLeftRight className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Chưa có yêu cầu thu cũ đổi mới</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Gửi thông tin xe hiện tại để nhân viên Lạc Việt EV thẩm định và báo giá.
                </p>
                <Link
                  href="/trade-in"
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors inline-block"
                >
                  Gửi yêu cầu định giá
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {tradeIns.map((request) => {
                  const statusMeta = TRADE_IN_STATUS_STYLE[request.status] ?? {
                    label: "Đang xử lý",
                    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                  };
                  const photoCount = Array.isArray(request.photos) ? request.photos.length : 0;
                  const canCancel = request.status === "SUBMITTED" || request.status === "REVIEWING";
                  const canAccept = request.status === "OFFERED";
                  const showOffer = Boolean(request.offerVnd) && (request.status === "OFFERED" || request.status === "ACCEPTED");
                  return (
                    <div
                      key={request.id}
                      className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between items-start mb-3 gap-2">
                          <span className="text-xs font-bold text-[#0066CC] uppercase tracking-wider">
                            {request.brand} {request.model}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                        </div>

                        <h2 className="text-sm font-bold text-slate-900 mb-1">
                          {request.dealer?.name ?? "Nhân viên phân bổ đại lý"}
                        </h2>
                        <p className="text-xs text-slate-500 mb-4">
                          Ngày gửi: {new Date(request.createdAt).toLocaleDateString("vi-VN")}
                        </p>

                        <div className="p-3.5 bg-[#FAFAFA] rounded-2xl text-xs space-y-1 mb-4 border border-slate-100">
                          <p>
                            Xe:{" "}
                            <strong>
                              {request.brand} {request.model} {request.year}
                            </strong>
                            {request.plate ? (
                              <>
                                {" "}
                                — <strong className="font-mono">{request.plate}</strong>
                              </>
                            ) : null}
                          </p>
                          <p>
                            Quãng đường: <strong>{request.mileageKm.toLocaleString("vi-VN")} km</strong>
                          </p>
                          <p>
                            Ảnh đính kèm: <strong>{photoCount.toLocaleString("vi-VN")}</strong>
                          </p>
                          {request.conditionNotes && (
                            <p className="text-slate-500">
                              Tình trạng: <em>{request.conditionNotes}</em>
                            </p>
                          )}
                        </div>

                        {showOffer && (
                          <div className="mb-4 rounded-2xl border border-cyan-200 bg-cyan-50/70 p-3.5 text-xs">
                            <div className="flex items-center justify-between gap-3">
                              <span className="font-semibold text-cyan-800">Báo giá thu cũ</span>
                              <strong className="text-base text-slate-950">{formatVND(request.offerVnd)}</strong>
                            </div>
                            {request.offerNote && <p className="mt-2 text-slate-600">{request.offerNote}</p>}
                            {request.status === "ACCEPTED" && request.appliedOrderId && (
                              <p className="mt-2 text-[11px] font-semibold text-emerald-700">Đang trừ vào đơn hàng {request.appliedOrderId}</p>
                            )}
                            {request.status === "ACCEPTED" && !request.appliedOrderId && (
                              <p className="mt-2 text-[11px] font-semibold text-emerald-700">Có thể áp dụng khi đặt cọc</p>
                            )}
                          </div>
                        )}

                        {request.status === "REJECTED" && request.rejectionReason && (
                          <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700">
                            Lý do từ chối: <strong>{request.rejectionReason}</strong>
                          </div>
                        )}
                      </div>

                      {(canAccept || canCancel) && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          {canAccept && (
                            <button
                              type="button"
                              onClick={() => setTradeInActionTarget({ request, action: "accept" })}
                              className="flex-1 bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-2 rounded-full transition-colors cursor-pointer"
                            >
                              Chấp nhận báo giá
                            </button>
                          )}
                          {canCancel && (
                            <button
                              type="button"
                              onClick={() => setTradeInActionTarget({ request, action: "cancel" })}
                              className="flex-1 text-xs text-red-700 hover:text-red-700 font-semibold border border-red-200 hover:bg-red-50 py-2 rounded-full transition-colors cursor-pointer"
                            >
                              Hủy yêu cầu
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === "referral" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0} className="space-y-6">
            {referralError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">{referralError}</p>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : !referral ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <Gift className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-4">Chưa có dữ liệu giới thiệu</h2>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : (
              <>
                <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-blue-50 text-[#0066CC] flex items-center justify-center shrink-0">
                        <Gift className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="font-display text-2xl font-medium text-slate-950">Giới thiệu bạn bè</h2>
                        <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                          Mỗi bên nhận {formatVND(referral.rewardVndPerSide)} credit khi đơn đủ điều kiện.
                        </p>
                      </div>
                    </div>
                    <div className="rounded-2xl bg-[#0B0B0C] px-5 py-4 text-[#F5F3EE] lg:text-right">
                      <span className="block text-[10px] font-semibold tracking-[0.16em] text-[#C9C5BD]">
                        Mức thưởng mỗi bên
                      </span>
                      <strong className="mt-1 block text-xl">{formatVND(referral.rewardVndPerSide)}</strong>
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-2xl border border-slate-200 bg-[#FAFAFA] p-4">
                      <span className="text-[11px] font-semibold tracking-[0.14em] text-slate-500">Mã của bạn</span>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <code className="rounded-xl bg-white border border-slate-200 px-3 py-2 font-mono text-base font-bold text-[#0066CC]">
                          {referral.referralCode}
                        </code>
                        <button
                          type="button"
                          aria-label="Sao chép mã giới thiệu"
                          onClick={() => void copyReferralText("code", referral.referralCode)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-slate-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedReferral === "code" ? "Đã sao chép" : "Sao chép"}
                        </button>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 bg-[#FAFAFA] p-4">
                      <span className="text-[11px] font-semibold tracking-[0.14em] text-slate-500">Nội dung chia sẻ</span>
                      <p className="mt-2 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs leading-relaxed text-slate-700">
                        {referralShareText}
                      </p>
                      <button
                        type="button"
                        aria-label="Sao chép nội dung giới thiệu"
                        onClick={() => void copyReferralText("share", referralShareText)}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-white cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        {copiedReferral === "share" ? "Đã sao chép" : "Sao chép nội dung"}
                      </button>
                    </div>
                  </div>

                  <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
                    Thưởng là tín dụng ưu đãi và được chi trả thủ công sau khi đơn của người được giới thiệu đủ điều kiện; không phải khoản chuyển tiền tức thì.
                  </p>
                </section>

                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
                  {[
                    { label: "Đã giới thiệu", value: referral.stats.invited },
                    { label: "Chờ đặt cọc", value: referral.stats.pending },
                    { label: "Đủ điều kiện", value: referral.stats.qualified },
                    { label: "Đã thưởng", value: referral.stats.rewarded },
                    { label: "Đã hủy", value: referral.stats.cancelled },
                  ].map((item) => (
                    <div key={item.label} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                      <p className="text-[11px] font-semibold tracking-[0.14em] text-slate-500">{item.label}</p>
                      <p className="mt-1.5 text-xl font-extrabold text-slate-950">{item.value.toLocaleString("vi-VN")}</p>
                    </div>
                  ))}
                </div>

                <section className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-6 py-5 border-b border-slate-100">
                    <h2 className="text-sm font-extrabold text-slate-950">Danh sách giới thiệu</h2>
                  </div>
                  {referral.referrals.length === 0 ? (
                    <div className="p-10 text-center">
                      <Gift className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                      <p className="text-xs text-slate-500">Chưa có lượt giới thiệu nào.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {referral.referrals.map((item) => {
                        const badge = REFERRAL_STATUS_STYLE[item.status] ?? {
                          label: "Đang xử lý",
                          badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                        };
                        return (
                          <div key={item.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <h2 className="text-sm font-bold text-slate-900">{item.refereeDisplayName}</h2>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Ngày giới thiệu: {new Date(item.createdAt).toLocaleDateString("vi-VN")}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {item.rewardVnd !== "0" && (
                                <span className="text-xs font-semibold text-slate-700">{formatVND(item.rewardVnd)} credit</span>
                              )}
                              <span className={`inline-flex text-[10px] font-bold px-2.5 py-1 rounded-full border ${badge.badgeClass}`}>
                                {badge.label}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        ) : activeTab === "reviews" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0} className="space-y-4">
            {reviewsError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Không kết nối được tới máy chủ để lấy danh sách đánh giá của bạn.
                </p>
                <button
                  type="button"
                  onClick={loadAll}
                  className="bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              </div>
            ) : reviews.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <Star className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Chưa có đánh giá nào</h2>
                <p className="text-xs text-slate-500">
                  Sau khi đơn đặt cọc được thanh toán, bạn có thể viết đánh giá trên trang của mẫu xe.
                </p>
              </div>
            ) : (
              reviews.map((review) => {
                const badge = REVIEW_STATUS_STYLE[review.status] ?? {
                  label: "Đang xử lý",
                  badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                };
                const dateLabel = formatReviewDateVi(review.createdAt);
                return (
                  <div key={review.id} className="bg-white rounded-2xl p-5 border border-slate-200">
                    {editingReviewId === review.id && token ? (
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          Chỉnh sửa đánh giá {review.vehicleModel.name}
                        </p>
                        <ReviewEditForm
                          reviewId={review.id}
                          token={token}
                          initialRating={review.rating}
                          initialTitle={review.title}
                          initialBody={review.body}
                          onUpdated={handleReviewUpdated}
                          onCancel={() => setEditingReviewId(null)}
                          onAuthExpired={handleReviewAuthExpired}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <Link
                            href={`/vehicles/${review.vehicleModel.slug}`}
                            className="text-sm font-bold text-slate-900 hover:text-[#0066CC] transition-colors"
                          >
                            {review.vehicleModel.name}
                          </Link>
                          <span className={`inline-flex text-[10px] font-bold px-2.5 py-1 rounded-full border ${badge.badgeClass}`}>
                            {badge.label}
                          </span>
                          {dateLabel ? (
                            <time dateTime={review.createdAt} className="ml-auto text-[11px] tabular-nums text-slate-500">
                              {dateLabel}
                            </time>
                          ) : null}
                        </div>
                        <StarRating rating={review.rating} className="mt-2" />
                        {review.title ? (
                          <h2 className="mt-2 break-words text-sm font-bold text-slate-900">{review.title}</h2>
                        ) : null}
                        <p className="mt-1.5 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600">
                          {review.body}
                        </p>
                        <div className="mt-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setBanner(null);
                              setEditingReviewId(review.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#0066CC] hover:text-[#0066CC] transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Sửa
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBanner(null);
                              setDeleteReviewError("");
                              setDeleteReviewTarget(review);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-full border border-red-200 px-3.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Xóa
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : activeTab === "notifications" ? (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0} className="space-y-4">
            {token && <EmailPreferences key={token} token={token} />}
            {notificationsError ? (
              <div role="alert" className="bg-white rounded-3xl p-12 text-center border border-red-200">
                <XCircle className="w-12 h-12 text-red-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Không tải được dữ liệu, vui lòng thử lại</h2>
                <p className="text-xs text-slate-500 mb-6">
                  Không kết nối được tới máy chủ để lấy thông báo của bạn.
                </p>
                <button
                  type="button"
                  onClick={() => setNotificationsReloadKey((value) => value + 1)}
                  className={`bg-slate-950 text-white text-xs font-semibold px-6 py-3 rounded-full hover:bg-[#0066CC] transition-colors cursor-pointer ${FOCUS_RING}`}
                >
                  Thử lại
                </button>
              </div>
            ) : notificationsLoading ? (
              <div role="status" aria-live="polite" className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <Loader2 className="w-8 h-8 animate-spin text-[#0066CC] mx-auto" />
                <p className="text-xs text-slate-500 mt-2">Đang tải thông báo...</p>
              </div>
            ) : notifications.length === 0 ? (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200">
                <BellOff className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h2 className="text-base font-bold text-slate-900 mb-1">Chưa có thông báo mới</h2>
                <p className="text-xs text-slate-500">
                  Mọi cập nhật về đặt cọc, hoàn tiền và lịch hẹn lái thử sẽ xuất hiện tại đây.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <p role="status" aria-live="polite" className="text-xs text-slate-600">
                    Trang {notificationsMeta.page} / {Math.max(1, notificationsMeta.pages)} · {notificationsMeta.total} thông báo
                  </p>
                  {notificationsUnreadCount > 0 && (
                    <button
                      type="button"
                      disabled={markAllReadBusy}
                      onClick={() => void markAllNotificationsRead()}
                      className={`inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer ${FOCUS_RING}`}
                    >
                      {markAllReadBusy ? "Đang cập nhật..." : "Đánh dấu tất cả đã đọc"}
                    </button>
                  )}
                </div>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`bg-white rounded-2xl p-5 border transition-all flex flex-wrap items-start justify-between gap-4 ${
                      n.read ? "border-slate-200" : "border-[#0066CC]/40 bg-blue-50/30 shadow-sm"
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {!n.read && <span className="w-2 h-2 rounded-full bg-[#0066CC]" />}
                        {n.href ? (
                          <Link
                            href={n.href}
                            onClick={() => void markNotificationRead(n.id)}
                            className={`text-sm font-bold text-slate-900 hover:text-[#0066CC] transition-colors ${FOCUS_RING}`}
                          >
                            {n.title}
                          </Link>
                        ) : (
                          <h2 className="text-sm font-bold text-slate-900">{n.title}</h2>
                        )}
                        <span className="text-[10px] text-slate-500">
                          {new Date(n.createdAt).toLocaleString("vi-VN")}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{n.body}</p>
                    </div>
                    {!n.read && (
                      <button
                        type="button"
                        disabled={markingNotificationIds.has(n.id)}
                        onClick={() => void markNotificationRead(n.id)}
                        className={`inline-flex min-h-11 items-center rounded-full px-2 text-[11px] font-bold text-[#0066CC] hover:underline whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-wait ${FOCUS_RING}`}
                      >
                        {markingNotificationIds.has(n.id) ? "Đang đánh dấu..." : "Đánh dấu đã đọc"}
                      </button>
                    )}
                  </div>
                ))}
                {notificationsMeta.pages > 1 && (
                  <nav
                    aria-label="Phân trang thông báo"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => setNotificationsPage((page) => Math.max(1, page - 1))}
                      disabled={notificationsLoading || notificationsMeta.page <= 1}
                      className={`inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${FOCUS_RING}`}
                    >
                      Trang trước
                    </button>
                    <span className="text-xs font-semibold text-slate-600">
                      Trang {notificationsMeta.page} / {notificationsMeta.pages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotificationsPage((page) => Math.min(notificationsMeta.pages, page + 1))}
                      disabled={notificationsLoading || notificationsMeta.page >= notificationsMeta.pages}
                      className={`inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${FOCUS_RING}`}
                    >
                      Trang sau
                    </button>
                  </nav>
                )}
              </>
            )}
          </div>
        ) : (
          <div role="tabpanel" id={`me-panel-${activeTab}`} aria-labelledby={`me-tab-${activeTab}`} tabIndex={0} className="space-y-6">
            {/* Member snapshot from this account's own orders and finance rows. */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {[
                {
                  label: "Đơn hàng đã tạo",
                  value: (finance?.totals?.orders ?? orders.length).toLocaleString("vi-VN"),
                  hint: `${(finance?.totals?.activeOrders ?? 0).toLocaleString("vi-VN")} đang xử lý`,
                },
                {
                  label: "Đã đặt cọc",
                  value: formatVND(finance?.totals?.totalDepositsPaidVnd ?? "0"),
                  hint: "Tổng tiền cọc đã thanh toán",
                },
                {
                  label: "Tiết kiệm ưu đãi",
                  value: formatVND(finance?.totals?.couponSavingsVnd ?? "0"),
                  hint: "Nhờ mã giảm giá đã áp dụng",
                },
                {
                  label: "Lịch lái thử",
                  value: testDrives.length.toLocaleString("vi-VN"),
                  hint: "Đã đăng ký tại showroom",
                },
              ].map((item) => (
                <div key={item.label} className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">{item.label}</p>
                  <p className="mt-1.5 text-lg sm:text-xl font-extrabold text-slate-950">{item.value}</p>
                  <p className="mt-1 text-[11px] text-slate-500">{item.hint}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#0066CC] flex items-center justify-center mb-3">
                <Tag className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-extrabold text-slate-900 mb-1">Mã giảm giá chào mừng</h2>
              <p className="text-xs text-slate-500 mb-4">
                Áp dụng mã giảm giá trực tiếp khi thanh toán đặt cọc trực tuyến trên cổng Lạc Việt ID.
              </p>
              <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl font-mono text-xs font-bold text-[#0066CC] text-center">
                WELCOME500
              </div>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3">
                <Zap className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-extrabold text-slate-900 mb-1">Ưu đãi sạc pin VIETCHARGE</h2>
              <p className="text-xs text-slate-500 mb-4">
                Ưu đãi sạc nhanh DC tại hệ thống trạm sạc VIETCHARGE phủ sóng trên toàn quốc.
              </p>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
                Áp dụng tự động qua App
              </span>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mb-3">
                <ParkingCircle className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-extrabold text-slate-900 mb-1">Đặc quyền đỗ xe Showroom</h2>
              <p className="text-xs text-slate-500 mb-4">
                Miễn phí kiểm tra xe định kỳ, rửa xe và sạc pin ưu tiên tại hệ thống Showroom Lạc Việt EV.
              </p>
              <span className="text-[11px] font-bold text-amber-700 bg-amber-50 px-3 py-1 rounded-full">
                Đặc quyền Lạc Việt Club
              </span>
            </div>
            </div>
          </div>
        )}
      </main>

      {selectedOrderForCert && (
        <ConfirmDialog
          title="Giấy xác nhận đặt cọc xe điện trực tuyến"
          eyebrow={
            <div className="flex items-center justify-center gap-2 mb-2">
              <span className="text-xl font-bold tracking-[0.2em] text-slate-950">LẠC VIỆT EV</span>
            </div>
          }
          caption={
            <p className="text-[11px] text-slate-500 font-mono mt-1">Mã chứng nhận: {selectedOrderForCert.id}</p>
          }
          headerClassName="text-center pb-6 border-b-2 border-slate-100"
          titleClassName="font-display text-2xl font-medium text-slate-900 uppercase tracking-wider"
          bodyClassName="py-6 space-y-4 text-xs"
          footerClassName="pt-4 border-t border-slate-100 flex items-center justify-end gap-3"
          panelClassName="bg-white rounded-3xl max-w-2xl w-full p-8 shadow-2xl border-2 border-slate-950 relative"
          showCloseIcon
          footerStart={
            <button
              type="button"
              onClick={() => window.print()}
              className="bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold px-4 py-2.5 rounded-full transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>In xác nhận</span>
            </button>
          }
          confirmLabel="Đóng"
          confirmClassName="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-5 py-2.5 rounded-full transition-colors cursor-pointer"
          description={
            <>
              <div className="p-4 bg-[#FAFAFA] rounded-2xl border border-slate-200">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-500 text-[11px]">Chủ hợp đồng:</span>
                    <p className="font-bold text-slate-900">{user?.name}</p>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[11px]">Email đăng ký:</span>
                    <p className="font-bold text-slate-900 truncate">{user?.email}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl border border-slate-200">
                  <span className="text-slate-500 text-[11px]">Mẫu xe đặt cọc:</span>
                  <p className="text-sm font-bold text-[#0066CC] mt-0.5">
                    {(() => {
                      const configuration = selectedOrderForCert.quote.snapshot?.configuration;
                      const slug = configuration?.trimId ? trimSlugMap[configuration.trimId] : undefined;
                      const rawName = configuration?.modelName || "Xe điện Lạc Việt";
                      return slug ? getDisplayVehicleName(slug, rawName) : rawName;
                    })()}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1">
                    Phiên bản: {selectedOrderForCert.quote.snapshot?.configuration?.trimName || "Tiêu chuẩn"}
                  </p>
                </div>

                <div className="p-4 rounded-2xl border border-slate-200">
                  <span className="text-slate-500 text-[11px]">Số tiền đặt cọc (10%):</span>
                  <p className="text-sm font-bold text-emerald-700 mt-0.5">
                    {formatVND(selectedOrderForCert.depositVnd)}
                  </p>
                  <p className="text-[11px] font-semibold mt-1 text-slate-600">
                    Trạng thái: {ORDER_STATUS_STYLE[selectedOrderForCert.status]?.label ?? "Đang xử lý"}
                  </p>
                </div>
              </div>

              <div className="p-3 bg-blue-50/60 rounded-xl text-[11px] text-slate-600 space-y-1">
                <p>
                  • Showroom giao dịch bàn giao: <strong>{selectedOrderForCert.dealer?.name || "Hệ thống Lạc Việt EV"}</strong>
                </p>
                <p>• Hợp đồng có giá trị giữ xe và áp dụng chính sách ưu đãi Lệ phí trước bạ 0% theo quy định.</p>
              </div>
            </>
          }
          onClose={() => setSelectedOrderForCert(null)}
          onConfirm={() => setSelectedOrderForCert(null)}
        />
      )}

      {cancelServiceTarget && (
        <ConfirmDialog
          title="Xác nhận hủy lịch bảo dưỡng"
          description={
            <p className="text-xs text-slate-600">
              Bạn chắc chắn muốn hủy lịch <strong>{serviceTypeLabelVi(cancelServiceTarget.serviceType)}</strong> ngày{" "}
              <strong>{formatServiceDayVi(cancelServiceTarget.slot?.date ?? "")}</strong> lúc{" "}
              <strong>{cancelServiceTarget.slot?.startTime}</strong> tại{" "}
              <strong>{cancelServiceTarget.dealer?.name}</strong>? Khung giờ đã đặt sẽ được giải phóng cho khách hàng
              khác.
            </p>
          }
          cancelLabel="Quay lại"
          confirmLabel="Xác nhận hủy lịch"
          busyLabel="Đang hủy..."
          busy={cancelServiceBusy}
          onClose={() => setCancelServiceTarget(null)}
          onConfirm={() => void confirmCancelServiceBooking()}
        />
      )}

      {tradeInActionTarget && (
        <ConfirmDialog
          title={tradeInActionTarget.action === "accept" ? "Xác nhận chấp nhận báo giá" : "Xác nhận hủy yêu cầu"}
          description={
            tradeInActionTarget.action === "accept" ? (
              <p className="text-xs text-slate-600 leading-relaxed">
                Bạn chấp nhận báo giá <strong>{formatVND(tradeInActionTarget.request.offerVnd)}</strong> cho xe{" "}
                <strong>
                  {tradeInActionTarget.request.brand} {tradeInActionTarget.request.model}{" "}
                  {tradeInActionTarget.request.year}
                </strong>
                ? Nhân viên sẽ liên hệ hoàn tất thủ tục; khoản thu cũ chưa tự trừ vào đơn trực tuyến.
              </p>
            ) : (
              <p className="text-xs text-slate-600 leading-relaxed">
                Bạn chắc chắn muốn hủy yêu cầu thu cũ đổi mới cho xe{" "}
                <strong>
                  {tradeInActionTarget.request.brand} {tradeInActionTarget.request.model}{" "}
                  {tradeInActionTarget.request.year}
                </strong>
                ? Yêu cầu đã hủy sẽ không được thẩm định tiếp.
              </p>
            )
          }
          cancelLabel="Quay lại"
          confirmLabel={tradeInActionTarget.action === "accept" ? "Chấp nhận báo giá" : "Xác nhận hủy"}
          busyLabel="Đang xử lý..."
          busy={tradeInActionBusy}
          tone={tradeInActionTarget.action === "accept" ? "neutral" : "danger"}
          onClose={() => setTradeInActionTarget(null)}
          onConfirm={() => void confirmTradeInAction()}
        />
      )}

      {cancelOrderTarget && (
        <ConfirmDialog
          title="Xác nhận hủy đơn hàng"
          description={
            <p className="text-xs text-slate-600">
              Bạn chắc chắn muốn hủy hợp đồng <strong className="font-mono">{cancelOrderTarget.id}</strong>? Nếu đã thanh toán tiền cọc, yêu cầu hoàn tiền sẽ được tạo tự động để bộ phận tài chính duyệt.
            </p>
          }
          details={
            <div>
              <label htmlFor="cancel-order-reason" className="block text-xs font-semibold text-slate-700 mb-1">Lý do hủy (không bắt buộc)</label>
              <input
                type="text"
                id="cancel-order-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ví dụ: Đổi phiên bản hoặc màu xe"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs focus:border-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC]"
              />
            </div>
          }
          cancelLabel="Quay lại"
          confirmLabel="Xác nhận hủy đơn"
          busyLabel="Đang hủy..."
          busy={cancelBusy}
          onClose={() => setCancelOrderTarget(null)}
          onConfirm={() => void confirmCancelOrder()}
        />
      )}

      {deleteReviewTarget && (
        <ReviewDeleteConfirm
          busy={deleteReviewBusy}
          errorText={deleteReviewError}
          onCancel={() => {
            if (!deleteReviewBusy) {
              setDeleteReviewTarget(null);
              setDeleteReviewError("");
            }
          }}
          onConfirm={() => void confirmDeleteReview()}
        />
      )}

      <OrderDetailDialog
        orderId={detailOrderId}
        token={token}
        onClose={() => setDetailOrderId(null)}
      />
    </div>
  );
}
