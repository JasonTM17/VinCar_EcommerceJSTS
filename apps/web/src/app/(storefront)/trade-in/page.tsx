"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeftRight, CheckCircle2, ImagePlus, Loader2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { apiErrorMessageVi } from "@/lib/api-error-vi";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import {
  TRADE_IN_UPLOAD_ACCEPT,
  TRADE_IN_UPLOAD_MAX_FILES,
  detectImageTypeFromMagicBytes,
  extensionForImageType,
  tradeInFileRejectionVi,
  tradeInUploadCountRejection,
  validateTradeInFileMeta,
} from "@/lib/trade-in-upload.ts";

type Dealer = { id: string; name: string; province: string; city: string; address: string; phone: string };
type TradeInCreated = {
  id: string;
  status: string;
  brand: string;
  model: string;
  year: number;
  mileageKm: number;
  plate?: string | null;
  dealer?: { id: string; name: string; province: string; city: string } | null;
};

/** Mirrors the backend DTO bounds exactly so client errors match the trust boundary. */
const VEHICLE_PLATE_PATTERN = /^[0-9A-Z][0-9A-Z .-]{2,19}$/i;
const MIN_VEHICLE_YEAR = 1990;
const MAX_VEHICLE_YEAR = new Date().getUTCFullYear() + 1;
const MAX_MILEAGE_KM = 2_000_000;
const MAX_PHOTOS = 12;

function isHttpUrl(value: string): boolean {
  if (value.length > 2048) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parsePhotoInput(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

type PhotoItem = {
  /** React key and the uuid inside the blob pathname — one random mint per file. */
  key: string;
  fileName: string;
  status: "uploading" | "confirming" | "ready" | "error";
  /** 0–100 while status is "uploading". */
  progress: number;
  /** Local object URL for the thumbnail; revoked on removal. Absent on pre-rejected files. */
  previewUrl: string | null;
  /** Confirmed blob URL once status is "ready". */
  url?: string;
  /** vi-VN per-file failure copy once status is "error". */
  error?: string;
};

export default function TradeInPage({
  searchParams,
}: {
  searchParams?: Promise<{ dealerId?: string }>;
}) {
  const sp = searchParams ? use(searchParams) : {};
  const router = useRouter();

  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [mileageKm, setMileageKm] = useState("");
  const [plate, setPlate] = useState("");
  const [conditionNotes, setConditionNotes] = useState("");
  const [photosText, setPhotosText] = useState("");
  const [dealers, setDealers] = useState<Dealer[]>([]);
  const [dealerId, setDealerId] = useState("");
  const [dealersError, setDealersError] = useState(false);

  const [created, setCreated] = useState<TradeInCreated | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Photo upload state. `uploadAvailable` is tri-state: null while the probe is
  // in flight so the picker never flashes in and out, false when the server
  // reports the feature unconfigured — the manual URL input below stays either way.
  const [uploadAvailable, setUploadAvailable] = useState<boolean | null>(null);
  const [photoItems, setPhotoItems] = useState<PhotoItem[]>([]);
  const [photoError, setPhotoError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  function loadDealers() {
    setDealersError(false);
    apiFetch<Dealer[]>("/dealers")
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        setDealers(list);
        const preferred = sp?.dealerId ? list.find((dealer) => dealer.id === sp.dealerId) : null;
        if (preferred) setDealerId(preferred.id);
      })
      .catch(() => setDealersError(true));
  }

  useEffect(() => {
    loadDealers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp?.dealerId]);

  // One availability probe per mount against our own server route (never the
  // Nest API). Any failure means "unavailable": the picker stays hidden and the
  // manual URL input — always rendered — is the honest fallback.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/uploads/trade-in")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { available?: unknown } | null) => {
        if (!cancelled) setUploadAvailable(data?.available === true);
      })
      .catch(() => {
        if (!cancelled) setUploadAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function patchPhotoItem(key: string, patch: Partial<PhotoItem>) {
    setPhotoItems((items) => items.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  const objectUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  function removePhotoItem(key: string) {
    setPhotoItems((items) => {
      const target = items.find((item) => item.key === key);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
        objectUrlsRef.current.delete(target.previewUrl);
      }
      return items.filter((item) => item.key !== key);
    });
  }

  /**
   * Per-file pipeline: magic bytes are read locally first (instant honest
   * feedback — the detected type, never the browser-reported MIME, decides the
   * extension and content type), then the bytes travel straight to blob storage
   * with a server-minted constrained token, then the server confirm endpoint
   * re-validates the stored bytes before the URL may join the photos array.
   */
  async function uploadOneFile(file: File, key: string, token: string) {
    const fail = (message: string) => patchPhotoItem(key, { status: "error", error: message });
    try {
      const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      const detected = detectImageTypeFromMagicBytes(head);
      if (!detected) {
        fail(tradeInFileRejectionVi("MAGIC"));
        return;
      }
      const pathname = `trade-in/${key}.${extensionForImageType(detected)}`;
      // The Blob client is substantial and is only needed after a valid file
      // is selected; keep it out of the initial trade-in route bundle.
      const { upload } = await import("@vercel/blob/client");
      const result = await upload(pathname, file, {
        access: "public",
        handleUploadUrl: "/api/uploads/trade-in",
        headers: { authorization: `Bearer ${token}` },
        contentType: detected,
        onUploadProgress: ({ percentage }) => {
          patchPhotoItem(key, { progress: Math.round(percentage) });
        },
      });
      patchPhotoItem(key, { status: "confirming", progress: 100 });
      const res = await fetch("/api/uploads/trade-in/confirm", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ url: result.url }),
      });
      if (!res.ok) {
        // UI copy stays client-controlled per the repo's vi-VN error policy; the
        // route's own vi-VN body serves non-browser API consumers.
        if (res.status === 401) {
          fail("Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.");
        } else if (res.status === 422) {
          fail(tradeInFileRejectionVi("MAGIC"));
        } else {
          fail("Không xác nhận được ảnh vừa tải lên. Vui lòng thử lại.");
        }
        return;
      }
      patchPhotoItem(key, { status: "ready", url: result.url });
    } catch {
      fail("Không tải được ảnh lên. Vui lòng kiểm tra kết nối mạng rồi thử lại.");
    }
  }

  function handleFilesSelected(fileList: FileList | null) {
    setPhotoError("");
    if (!fileList || fileList.length === 0) return;
    const token = localStorage.getItem(STORAGE_KEYS.token);
    if (!token) {
      setPhotoError("Vui lòng đăng nhập để tải ảnh xe lên.");
      return;
    }
    const files = Array.from(fileList);
    // Error tiles are not photos — only in-flight and successful uploads consume the cap.
    const activeCount = photoItems.filter((item) => item.status !== "error").length;
    if (tradeInUploadCountRejection(activeCount, files.length)) {
      setPhotoError(tradeInFileRejectionVi("COUNT"));
      return;
    }
    for (const file of files) {
      const key = crypto.randomUUID();
      const rejection = validateTradeInFileMeta({ size: file.size, type: file.type });
      if (rejection) {
        setPhotoItems((items) => [
          ...items,
          { key, fileName: file.name, status: "error", progress: 0, previewUrl: null, error: tradeInFileRejectionVi(rejection) },
        ]);
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      objectUrlsRef.current.add(previewUrl);
      setPhotoItems((items) => [
        ...items,
        { key, fileName: file.name, status: "uploading", progress: 0, previewUrl },
      ]);
      void uploadOneFile(file, key, token);
    }
  }

  const photoUrls = useMemo(() => parsePhotoInput(photosText), [photosText]);
  const uploadedPhotoUrls = useMemo(
    () => photoItems.flatMap((item) => (item.status === "ready" && item.url ? [item.url] : [])),
    [photoItems],
  );
  const uploadsInFlight = photoItems.some((item) => item.status === "uploading" || item.status === "confirming");
  /**
   * Everything the API receives: confirmed uploads first, then the manual lines.
   * Intentionally NOT pre-deduped — duplicate detection stays a validation error
   * so a mistyped repeated line is never silently dropped from the submission.
   */
  const allPhotoUrls = useMemo(() => [...uploadedPhotoUrls, ...photoUrls], [uploadedPhotoUrls, photoUrls]);
  const selectedDealer = dealers.find((dealer) => dealer.id === dealerId);
  const mileageDisplay = useMemo(() => {
    if (!/^\d+$/.test(mileageKm.trim())) return mileageKm.trim() || "—";
    return `${Number(mileageKm.trim()).toLocaleString("vi-VN")} km`;
  }, [mileageKm]);

  async function submit() {
    setLoading(true);
    setError("");

    try {
      const trimmedBrand = brand.trim();
      if (!trimmedBrand) {
        setError("Vui lòng nhập hãng xe hiện tại.");
        return;
      }
      if (trimmedBrand.length > 80) {
        setError("Hãng xe tối đa 80 ký tự.");
        return;
      }

      const trimmedModel = model.trim();
      if (!trimmedModel) {
        setError("Vui lòng nhập mẫu xe hiện tại.");
        return;
      }
      if (trimmedModel.length > 100) {
        setError("Mẫu xe tối đa 100 ký tự.");
        return;
      }

      const yearText = year.trim();
      if (!/^\d+$/.test(yearText)) {
        setError(`Năm sản xuất phải là số nguyên từ ${MIN_VEHICLE_YEAR} đến ${MAX_VEHICLE_YEAR}.`);
        return;
      }
      const yearNumber = Number(yearText);
      if (!Number.isInteger(yearNumber) || yearNumber < MIN_VEHICLE_YEAR || yearNumber > MAX_VEHICLE_YEAR) {
        setError(`Năm sản xuất phải là số nguyên từ ${MIN_VEHICLE_YEAR} đến ${MAX_VEHICLE_YEAR}.`);
        return;
      }

      const mileageText = mileageKm.trim();
      if (!/^\d+$/.test(mileageText)) {
        setError(`Số km đã đi phải là số nguyên từ 0 đến ${MAX_MILEAGE_KM.toLocaleString("vi-VN")}.`);
        return;
      }
      const mileageNumber = Number(mileageText);
      if (!Number.isInteger(mileageNumber) || mileageNumber < 0 || mileageNumber > MAX_MILEAGE_KM) {
        setError(`Số km đã đi phải là số nguyên từ 0 đến ${MAX_MILEAGE_KM.toLocaleString("vi-VN")}.`);
        return;
      }

      const token = localStorage.getItem(STORAGE_KEYS.token);
      if (!token) {
        // Preserve dealer/model query params so login returns to the same request.
        const query = typeof window !== "undefined" ? window.location.search : "";
        router.push("/login?next=" + encodeURIComponent("/trade-in" + query));
        return;
      }

      const plateValue = plate.trim().toUpperCase();
      if (plateValue && (plateValue.length < 4 || plateValue.length > 20 || !VEHICLE_PLATE_PATTERN.test(plateValue))) {
        setError("Biển số xe chưa hợp lệ. Vui lòng nhập đúng biển số xe của bạn (ví dụ: 30A-123.45).");
        return;
      }

      const notesValue = conditionNotes.trim();
      if (notesValue.length > 1000) {
        setError("Ghi chú tình trạng xe tối đa 1.000 ký tự.");
        return;
      }

      if (uploadsInFlight) {
        setError("Vui lòng đợi các ảnh tải lên xong rồi gửi yêu cầu.");
        return;
      }

      if (allPhotoUrls.length > MAX_PHOTOS) {
        setError(`Tổng số ảnh (tải lên và đường dẫn) tối đa ${MAX_PHOTOS} ảnh.`);
        return;
      }
      if (new Set(allPhotoUrls).size !== allPhotoUrls.length) {
        setError("Các đường dẫn ảnh không được trùng nhau.");
        return;
      }
      if (allPhotoUrls.some((url) => !isHttpUrl(url))) {
        setError("Mỗi đường dẫn ảnh phải bắt đầu bằng http:// hoặc https://.");
        return;
      }

      const result = await apiFetch<TradeInCreated>("/trade-in-requests", {
        method: "POST",
        token,
        body: JSON.stringify({
          brand: trimmedBrand,
          model: trimmedModel,
          year: yearNumber,
          mileageKm: mileageNumber,
          ...(plateValue ? { plate: plateValue } : {}),
          ...(notesValue ? { conditionNotes: notesValue } : {}),
          ...(allPhotoUrls.length > 0 ? { photos: allPhotoUrls } : {}),
          ...(dealerId ? { dealerId } : {}),
        }),
      });
      setCreated(result);
    } catch (e) {
      setError(apiErrorMessageVi(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="max-w-[1440px] mx-auto px-6 lg:px-16 py-10">
      <div className="border-b border-slate-200 pb-6 mb-8">
        <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-[0.22em] block mb-1">
          THU CŨ ĐỔI MỚI
        </span>
        <h1 className="font-display text-4xl sm:text-5xl font-medium text-slate-950 tracking-tight">
          Định giá xe hiện tại của bạn
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Gửi thông tin xe để nhân viên Lạc Việt EV thẩm định và liên hệ báo giá.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7 space-y-6">
          {created ? (
            <div className="bg-white p-6 sm:p-8 rounded-3xl border border-emerald-200 shadow-sm space-y-5">
              <div className="flex items-center gap-3">
                <span className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-slate-950">Đã gửi yêu cầu thu cũ đổi mới</h2>
                  <p className="text-xs text-slate-500">Nhân viên sẽ liên hệ thẩm định xe của bạn.</p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAFAFA] border border-slate-200 text-xs space-y-2">
                <p>
                  Mã yêu cầu: <strong className="font-mono text-slate-900">{created.id}</strong>
                </p>
                <p>
                  Xe:{" "}
                  <strong>
                    {created.brand} {created.model} {created.year}
                  </strong>
                </p>
                <p>
                  Đại lý tiếp nhận: <strong>{created.dealer?.name ?? "Nhân viên phân bổ"}</strong>
                </p>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Khi có báo giá, bạn có thể xem và chấp nhận trong tài khoản. Sau khi chấp nhận, nhân viên sẽ liên hệ hoàn tất thủ tục.
              </p>

              <div className="flex flex-wrap gap-3">
                <Link
                  href="/me?tab=tradein"
                  className="bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold px-5 py-3 rounded-full shadow transition-all"
                >
                  Theo dõi yêu cầu
                </Link>
                <button
                  type="button"
                  onClick={() => setCreated(null)}
                  className="border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold px-5 py-3 rounded-full transition-all cursor-pointer"
                >
                  Gửi thêm yêu cầu
                </button>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <div role="alert" className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-red-700 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4 shadow-sm">
                <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    1
                  </span>
                  Thông tin xe hiện tại
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="tradein-brand" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Hãng xe:
                    </label>
                    <input
                      type="text"
                      id="tradein-brand"
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="Ví dụ: Toyota"
                      maxLength={80}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="tradein-model" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Mẫu xe:
                    </label>
                    <input
                      type="text"
                      id="tradein-model"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="Ví dụ: Vios G"
                      maxLength={100}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="tradein-year" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Năm sản xuất:
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      id="tradein-year"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                      placeholder="Ví dụ: 2020"
                      minLength={4}
                      maxLength={4}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                  <div>
                    <label htmlFor="tradein-mileage" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Số km đã đi:
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      id="tradein-mileage"
                      value={mileageKm}
                      onChange={(e) => setMileageKm(e.target.value)}
                      placeholder="Ví dụ: 45200"
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="tradein-plate" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                      Biển số xe (không bắt buộc):
                    </label>
                    <input
                      type="text"
                      id="tradein-plate"
                      value={plate}
                      onChange={(e) => setPlate(e.target.value.toUpperCase())}
                      placeholder="Ví dụ: 30A-123.45"
                      maxLength={20}
                      autoComplete="off"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 uppercase"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="tradein-notes" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Tình trạng xe (không bắt buộc):
                  </label>
                  <textarea
                    id="tradein-notes"
                    value={conditionNotes}
                    onChange={(e) => setConditionNotes(e.target.value)}
                    placeholder="Ví dụ: xe bảo dưỡng định kỳ, không tai nạn"
                    maxLength={1000}
                    rows={3}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 resize-none"
                  />
                </div>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4 shadow-sm">
                <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    2
                  </span>
                  Ảnh xe
                </h2>

                {uploadAvailable && (
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={TRADE_IN_UPLOAD_ACCEPT}
                      multiple
                      className="hidden"
                      aria-hidden="true"
                      tabIndex={-1}
                      onChange={(e) => {
                        handleFilesSelected(e.target.files);
                        // Same-file reselection must fire onChange again.
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={loading}
                      className="w-full border-2 border-dashed border-slate-300 hover:border-[#0066CC] rounded-2xl px-4 py-5 text-xs font-semibold text-slate-700 hover:text-[#0066CC] transition-colors flex flex-col items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <ImagePlus className="w-6 h-6" />
                      <span>Chọn hoặc chụp ảnh xe</span>
                      <span className="text-[11px] font-normal text-slate-500">
                        Tối đa {TRADE_IN_UPLOAD_MAX_FILES} ảnh, mỗi ảnh 5MB — JPEG, PNG hoặc WebP
                      </span>
                    </button>
                  </div>
                )}

                {uploadAvailable === false && (
                  <p className="text-[11px] text-slate-500">
                    Tải ảnh trực tiếp tạm thời chưa khả dụng — bạn vẫn có thể dán đường dẫn ảnh bên dưới.
                  </p>
                )}

                {photoItems.length > 0 && (
                  <ul className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                    {photoItems.map((item) => (
                      <li key={item.key} className="relative aspect-square">
                        <div
                          className={`w-full h-full rounded-xl border overflow-hidden bg-slate-100 flex items-center justify-center ${
                            item.status === "error" ? "border-red-300" : "border-slate-200"
                          }`}
                        >
                          {item.previewUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.previewUrl} alt={item.fileName} className="w-full h-full object-cover" />
                          ) : (
                            <AlertCircle className="w-6 h-6 text-red-400" />
                          )}
                          {(item.status === "uploading" || item.status === "confirming") && (
                            <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center gap-1 text-white">
                              <Loader2 className="w-5 h-5 animate-spin" />
                              <span className="text-[10px] font-semibold">
                                {item.status === "uploading" ? `${item.progress}%` : "Đang kiểm tra..."}
                              </span>
                            </div>
                          )}
                          {item.status === "error" && item.previewUrl && (
                            <div className="absolute inset-0 bg-red-950/55 flex items-center justify-center">
                              <AlertCircle className="w-6 h-6 text-red-200" />
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removePhotoItem(item.key)}
                          aria-label={`Xóa ảnh ${item.fileName}`}
                          className="absolute -top-1.5 -right-1.5 min-h-11 min-w-11 rounded-full bg-slate-950 text-white inline-flex items-center justify-center hover:bg-red-600 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        {item.status === "error" && item.error && (
                          <p role="alert" className="absolute inset-x-0 bottom-0 bg-red-600/90 text-white text-[9px] leading-tight font-semibold px-1.5 py-1 rounded-b-xl">
                            {item.error}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {photoError && (
                  <p role="alert" className="text-[11px] text-red-700 font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{photoError}</span>
                  </p>
                )}

                <div>
                  <label htmlFor="tradein-photos" className="block text-[11px] text-slate-600 mb-1 font-semibold">
                    Đường dẫn ảnh (không bắt buộc):
                  </label>
                  <textarea
                    id="tradein-photos"
                    value={photosText}
                    onChange={(e) => setPhotosText(e.target.value)}
                    placeholder="https://example.com/anh-xe-1.jpg"
                    rows={4}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 resize-none font-mono"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Mỗi dòng một đường dẫn http(s) — tổng cộng tối đa 12 ảnh.</p>
                </div>
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-3 shadow-sm">
                <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    3
                  </span>
                  Đại lý thẩm định
                </h2>

                {dealersError ? (
                  <div className="p-4 rounded-2xl border border-red-200 bg-red-50 text-xs text-red-700 space-y-2">
                    <p className="font-semibold">Không tải được danh sách đại lý, vui lòng thử lại.</p>
                    <button
                      type="button"
                      onClick={loadDealers}
                      className="px-4 py-2 rounded-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : (
                  <select
                    value={dealerId}
                    aria-label="Đại lý thẩm định"
                    onChange={(e) => setDealerId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-950 font-semibold focus:border-[#0066CC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                  >
                    <option value="">Để nhân viên phân bổ</option>
                    {dealers.map((dealer) => (
                      <option key={dealer.id} value={dealer.id}>
                        {dealer.name} — {dealer.city}
                      </option>
                    ))}
                  </select>
                )}

                {selectedDealer && (
                  <p className="text-[11px] text-slate-500">
                    Địa chỉ: {selectedDealer.address} • Hotline: {selectedDealer.phone}
                  </p>
                )}
              </div>

              <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                <h2 className="text-xs font-bold text-slate-950 uppercase tracking-wider flex items-center gap-2 mb-4">
                  <span className="w-5 h-5 rounded-full bg-slate-950 text-white text-[11px] flex items-center justify-center">
                    4
                  </span>
                  Gửi yêu cầu
                </h2>
                <button
                  type="button"
                  onClick={submit}
                  disabled={loading || uploadsInFlight}
                  className="w-full bg-slate-950 hover:bg-[#0066CC] text-white text-xs font-semibold py-3.5 rounded-full shadow transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang gửi yêu cầu...</span>
                    </>
                  ) : (
                    <>
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>Gửi yêu cầu định giá</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5 sticky top-24">
            <span className="text-xs font-semibold text-[#0066CC] uppercase tracking-wider block">
              TÓM TẮT XE THU CŨ
            </span>

            <div className="space-y-3 text-xs text-slate-700">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Xe:</span>
                <strong className="text-right">
                  {brand.trim() || model.trim() ? `${brand.trim()} ${model.trim()}`.trim() : "—"}
                </strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Năm sản xuất:</span>
                <strong className="text-right">{year.trim() || "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Số km:</span>
                <strong className="text-right">{mileageDisplay}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Biển số:</span>
                <strong className="text-right font-mono">{plate.trim() || "—"}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Ảnh:</span>
                <strong className="text-right">{allPhotoUrls.length.toLocaleString("vi-VN")}</strong>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Đại lý:</span>
                <strong className="text-right">{selectedDealer?.name ?? "Nhân viên phân bổ"}</strong>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 text-xs text-slate-700 leading-relaxed">
              Báo giá do nhân viên xác nhận sau thẩm định. Khi bạn chấp nhận báo giá, khoản thu cũ có thể được áp dụng trực tiếp khi đặt cọc trực tuyến.
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
