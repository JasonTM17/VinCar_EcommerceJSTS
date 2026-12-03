import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Calendar,
  CarFront,
  CheckCircle2,
  Eye,
  MapPin,
  Phone,
  Search,
  Shield,
  X,
} from 'lucide-react';
import {
  CostEstimatorTab,
  CUSTOMER_TOOLS_CONFIG,
  formatMillionLabel,
  formatVndCurrency,
  HEADER_MODELS,
  HEADER_SHOWROOMS,
  HEADER_TECHNOLOGIES,
  HeaderCarModel,
  HeaderShowroomItem,
  HeaderTechItem,
  MISSING_SPEC_TEXT,
  SHOWROOM_AREAS,
  ShowroomCityArea,
  ToolModalId,
} from '../../data/headerToolsData';

export interface CustomerToolsDialogsProps {
  activeModal: ToolModalId | null;
  costTab: CostEstimatorTab;
  selectedModelSlug: string | null;
  selectedTechId: string | null;
  selectedShowroomId: string | null;
  onChangeCostTab: (tab: CostEstimatorTab) => void;
  onOpenModal: (
    modal: ToolModalId,
    options?: {
      modelSlug?: string;
      techId?: string;
      showroomId?: string;
      costTab?: CostEstimatorTab;
    },
  ) => void;
  onClose: () => void;
  onNavigateRoute: (href: string) => void;
}

const PHONE_REGEX = /^0[0-9]{9}$/;

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolveModalTitle(
  activeModal: ToolModalId | null,
  costTab: CostEstimatorTab,
  model: HeaderCarModel | undefined,
  tech: HeaderTechItem | undefined,
): string {
  switch (activeModal) {
    case 'product-detail':
      return model ? model.name : 'Thông tin mẫu xe';
    case 'tech-detail':
      return tech ? tech.title : 'Công nghệ Lạc Việt EV';
    case 'test-drive':
      return 'Đăng ký lái thử xe';
    case 'cost-estimator':
      return costTab === 'insurance' ? 'Dự toán phí bảo hiểm' : 'Dự toán tài chính';
    case 'showrooms':
      return 'Liên hệ đại lý Lạc Việt EV';
    case 'compare':
      return 'So sánh xe';
    case 'vr-showroom':
      return 'VR Showroom 360°';
    case 'search':
      return 'Tìm kiếm mẫu xe';
    default:
      return '';
  }
}

export const CustomerToolsDialogs: React.FC<CustomerToolsDialogsProps> = ({
  activeModal,
  costTab,
  selectedModelSlug,
  selectedTechId,
  selectedShowroomId,
  onChangeCostTab,
  onOpenModal,
  onClose,
  onNavigateRoute,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const defaultModel = useMemo(
    () =>
      HEADER_MODELS.find((m) => m.slug === selectedModelSlug) || HEADER_MODELS[0],
    [selectedModelSlug],
  );

  const activeTech = useMemo(
    () =>
      HEADER_TECHNOLOGIES.find((t) => t.id === selectedTechId) ||
      HEADER_TECHNOLOGIES[0],
    [selectedTechId],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (activeModal) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [activeModal]);

  const isWide =
    activeModal === 'compare' ||
    activeModal === 'vr-showroom' ||
    activeModal === 'showrooms';

  const modalTitle = resolveModalTitle(
    activeModal,
    costTab,
    defaultModel,
    activeTech,
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="lv-tool-dialog-title"
      className={`lv-dialog ${isWide ? 'lv-dialog--wide' : ''}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
    >
      {activeModal && (
        <div
          className="flex flex-col max-h-[90dvh]"
          style={{
            backgroundColor: 'var(--lv-hdr-surface)',
            color: 'var(--lv-hdr-text)',
          }}
        >
          {/* Đầu hộp thoại */}
          <div
            className="flex items-center justify-between gap-4 px-5 sm:px-6 py-4 border-b"
            style={{ borderColor: 'var(--lv-hdr-border)' }}
          >
            <h2
              id="lv-tool-dialog-title"
              className="text-lg sm:text-xl font-bold tracking-tight"
            >
              {modalTitle}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại"
              className="lv-hdr-focus w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer"
              style={{
                borderColor: 'var(--lv-hdr-border)',
                color: 'var(--lv-hdr-muted)',
                backgroundColor: 'var(--lv-hdr-surface-alt)',
              }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Nội dung hộp thoại */}
          <div className="p-5 sm:p-6 overflow-y-auto">
            {activeModal === 'product-detail' && defaultModel && (
              <ProductDetailView
                model={defaultModel}
                onBookTestDrive={() =>
                  onOpenModal('test-drive', { modelSlug: defaultModel.slug })
                }
                onOpenFinance={() =>
                  onOpenModal('cost-estimator', {
                    modelSlug: defaultModel.slug,
                    costTab: 'finance',
                  })
                }
                onOpenDetailPage={() => {
                  onClose();
                  onNavigateRoute(`/vehicles/${defaultModel.slug}`);
                }}
              />
            )}

            {activeModal === 'tech-detail' && activeTech && (
              <TechDetailView
                tech={activeTech}
                onExploreModels={() => onOpenModal('compare')}
                onBookTestDrive={() => onOpenModal('test-drive')}
              />
            )}

            {activeModal === 'test-drive' && (
              <TestDriveDialogView
                initialModelSlug={selectedModelSlug}
                initialShowroomId={selectedShowroomId}
                onClose={onClose}
              />
            )}

            {activeModal === 'cost-estimator' && (
              <CostEstimatorView
                activeTab={costTab}
                initialModelSlug={selectedModelSlug}
                onChangeTab={onChangeCostTab}
              />
            )}

            {activeModal === 'showrooms' && (
              <ShowroomsView
                onSelectTestDrive={(showroomId) =>
                  onOpenModal('test-drive', { showroomId })
                }
                onSelectVr={(showroomId) =>
                  onOpenModal('vr-showroom', { showroomId })
                }
              />
            )}

            {activeModal === 'compare' && <CompareModelsView />}

            {activeModal === 'vr-showroom' && (
              <VrShowroomView
                initialShowroomId={selectedShowroomId}
                onBookShowroom={(showroomId) =>
                  onOpenModal('test-drive', { showroomId })
                }
              />
            )}

            {activeModal === 'search' && (
              <SearchModelsView
                onSelectModel={(modelSlug) =>
                  onOpenModal('product-detail', { modelSlug })
                }
              />
            )}
          </div>
        </div>
      )}
    </dialog>
  );
};

/* ==========================================================================
   1. Chi tiết mẫu xe trong Mega-Menu
   ========================================================================== */
const ProductDetailView: React.FC<{
  model: HeaderCarModel;
  onBookTestDrive: () => void;
  onOpenFinance: () => void;
  onOpenDetailPage: () => void;
}> = ({ model, onBookTestDrive, onOpenFinance, onOpenDetailPage }) => {
  const [selectedColorIdx, setSelectedColorIdx] = useState(0);

  useEffect(() => {
    setSelectedColorIdx(0);
  }, [model.slug]);

  const activeColor = model.colors[selectedColorIdx] || model.colors[0];
  const displayImage = activeColor?.image || model.image;

  return (
    <div className="space-y-5">
      <div
        className="rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-5 border"
        style={{
          backgroundColor: 'var(--lv-hdr-surface-alt)',
          borderColor: 'var(--lv-hdr-border)',
        }}
      >
        <div className="w-full sm:w-56 aspect-[16/9] rounded-xl overflow-hidden flex items-center justify-center shrink-0 bg-white/90 p-2">
          {displayImage ? (
            <img
              src={displayImage}
              alt={model.name}
              className="w-full h-full object-contain"
            />
          ) : (
            <CarFront className="w-12 h-12 text-slate-400" />
          )}
        </div>
        <div className="flex-1 min-w-0 text-center sm:text-left">
          <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--lv-hdr-muted)' }}>
            {model.segment} · {model.bodyType} · {model.seats} chỗ
          </div>
          <div
            className="text-2xl font-extrabold mt-1"
            style={{ color: 'var(--lv-tool-accent-text)' }}
          >
            {formatMillionLabel(model.basePrice)}
          </div>
          <div className="text-xs mt-0.5" style={{ color: 'var(--lv-hdr-muted)' }}>
            Giá niêm yết từ {formatVndCurrency(model.basePrice)}
          </div>
          <p className="text-sm mt-2 leading-relaxed">{model.tagline}</p>
        </div>
      </div>

      {model.colors.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold" style={{ color: 'var(--lv-hdr-muted)' }}>
            Màu sắc khả dụng:
          </span>
          {model.colors.map((c, idx) => {
            const selected = idx === selectedColorIdx;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedColorIdx(idx)}
                className="lv-hdr-focus inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium cursor-pointer transition"
                style={{
                  borderColor: selected ? 'var(--lv-tool-accent)' : 'var(--lv-hdr-border)',
                  backgroundColor: selected ? 'var(--lv-tool-accent-tint)' : 'var(--lv-hdr-card-bg)',
                  color: 'var(--lv-hdr-text)',
                }}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                  style={{ backgroundColor: c.hex }}
                />
                <span>{c.name}</span>
              </button>
            );
          })}
          {activeColor && !activeColor.image && (
            <span className="text-[11px]" style={{ color: 'var(--lv-hdr-muted)' }}>
              (Ảnh màu thực tế đang cập nhật)
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: 'Quãng đường',
            value: model.rangeKm !== null ? `${model.rangeKm} km` : MISSING_SPEC_TEXT,
          },
          {
            label: 'Công suất',
            value: model.powerHp !== null ? `${model.powerHp} HP` : MISSING_SPEC_TEXT,
          },
          { label: 'Số chỗ ngồi', value: `${model.seats} chỗ` },
          { label: 'Sạc nhanh', value: model.chargingTime ?? MISSING_SPEC_TEXT },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl p-3 border"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
            }}
          >
            <div className="text-[11px] font-medium" style={{ color: 'var(--lv-hdr-muted)' }}>
              {item.label}
            </div>
            <div className="text-sm font-bold mt-1">{item.value}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={onBookTestDrive}
          className="lv-hdr-focus inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition"
          style={{
            backgroundColor: 'var(--lv-tool-accent)',
            color: 'var(--lv-tool-accent-fg)',
          }}
        >
          <Calendar className="w-4 h-4" />
          <span>Đăng ký lái thử</span>
        </button>

        <button
          type="button"
          onClick={onOpenFinance}
          className="lv-hdr-focus inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border text-sm font-semibold cursor-pointer transition"
          style={{
            borderColor: 'var(--lv-hdr-border)',
            backgroundColor: 'var(--lv-hdr-card-bg)',
            color: 'var(--lv-hdr-text)',
          }}
        >
          <Calculator className="w-4 h-4" />
          <span>Dự toán trả góp</span>
        </button>

        {model.hasDetailPage && (
          <button
            type="button"
            onClick={onOpenDetailPage}
            className="lv-hdr-focus inline-flex items-center gap-1.5 text-sm font-semibold ml-auto cursor-pointer"
            style={{ color: 'var(--lv-tool-accent-text)' }}
          >
            <span>Xem trang chi tiết</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

/* ==========================================================================
   2. Chi tiết công nghệ
   ========================================================================== */
const TechDetailView: React.FC<{
  tech: HeaderTechItem;
  onExploreModels: () => void;
  onBookTestDrive: () => void;
}> = ({ tech, onExploreModels, onBookTestDrive }) => (
  <div className="space-y-5">
    <div
      className="rounded-2xl p-6 text-white relative overflow-hidden"
      style={{
        background: `linear-gradient(135deg, ${tech.gradientFrom}, ${tech.gradientTo})`,
      }}
    >
      {tech.image && (
        <img
          src={tech.image}
          alt={tech.title}
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
      )}
      <div className="relative z-10">
        <span className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-100">
          {tech.label}
        </span>
        <h3 className="text-2xl font-extrabold mt-1">{tech.title}</h3>
      </div>
    </div>

    <p className="text-sm leading-relaxed">{tech.description}</p>

    <div
      className="text-xs px-3.5 py-2.5 rounded-xl border"
      style={{
        backgroundColor: 'var(--lv-hdr-input-bg)',
        borderColor: 'var(--lv-hdr-border)',
        color: 'var(--lv-hdr-muted)',
      }}
    >
      {/* TODO: replace with real data */}
      Nội dung công nghệ đang dùng dữ liệu giới thiệu mẫu; thông số chuyên sâu theo từng dòng xe được hiển thị trong trang cấu hình xe.
    </div>

    <div className="flex flex-wrap gap-3">
      <button
        type="button"
        onClick={onBookTestDrive}
        className="lv-hdr-focus px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer transition"
        style={{
          backgroundColor: 'var(--lv-tool-accent)',
          color: 'var(--lv-tool-accent-fg)',
        }}
      >
        Đăng ký trải nghiệm thực tế
      </button>
      <button
        type="button"
        onClick={onExploreModels}
        className="lv-hdr-focus px-5 py-2.5 rounded-xl border text-sm font-semibold cursor-pointer transition"
        style={{
          borderColor: 'var(--lv-hdr-border)',
          backgroundColor: 'var(--lv-hdr-card-bg)',
          color: 'var(--lv-hdr-text)',
        }}
      >
        So sánh các mẫu xe
      </button>
    </div>
  </div>
);

/* ==========================================================================
   3. Đăng ký lái thử (POST API nếu sẵn sàng; không âm thầm giả lập)
   ========================================================================== */
const TestDriveDialogView: React.FC<{
  initialModelSlug: string | null;
  initialShowroomId: string | null;
  onClose: () => void;
}> = ({ initialModelSlug, initialShowroomId, onClose }) => {
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [modelSlug, setModelSlug] = useState(
    () => initialModelSlug || HEADER_MODELS[0]?.slug || '',
  );
  const [showroomId, setShowroomId] = useState(
    () => initialShowroomId || HEADER_SHOWROOMS[0]?.id || '',
  );
  const [testDate, setTestDate] = useState(todayIso);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    mode: 'api' | 'todo-fallback';
    message: string;
    detail?: string;
  } | null>(null);

  useEffect(() => {
    if (initialModelSlug) setModelSlug(initialModelSlug);
  }, [initialModelSlug]);

  useEffect(() => {
    if (initialShowroomId) setShowroomId(initialShowroomId);
  }, [initialShowroomId]);

  const chosenModel = HEADER_MODELS.find((m) => m.slug === modelSlug) || HEADER_MODELS[0];
  const chosenShowroom =
    HEADER_SHOWROOMS.find((s) => s.id === showroomId) || HEADER_SHOWROOMS[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();

    if (!trimmedName) {
      setValidationError('Vui lòng nhập họ và tên.');
      return;
    }
    if (!PHONE_REGEX.test(trimmedPhone)) {
      setValidationError('Số điện thoại phải bắt đầu bằng số 0 và gồm đúng 10 chữ số.');
      return;
    }
    if (!testDate || testDate < todayIso) {
      setValidationError('Ngày lái thử không được nhỏ hơn ngày hôm nay.');
      return;
    }

    setSubmitting(true);
    try {
      // TODO: Kết nối API hoàn chỉnh (/api/v1/test-drives yêu cầu customerEmail và ID xe/showroom hợp lệ trong DB)
      const response = await fetch('/api/v1/test-drives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(3500),
        body: JSON.stringify({
          customerName: trimmedName,
          customerPhone: trimmedPhone,
          modelId: chosenModel?.id || modelSlug,
          showroomId: chosenShowroom?.backendId || chosenShowroom?.id || showroomId,
          preferredDate: new Date(testDate).toISOString(),
        }),
      });

      if (response.ok) {
        const data = await response.json().catch(() => ({}));
        setSubmitResult({
          mode: 'api',
          message:
            data?.message ||
            `Đã gửi yêu cầu lái thử mẫu ${chosenModel?.name} tại ${chosenShowroom?.name}.`,
        });
      } else {
        setSubmitResult({
          mode: 'todo-fallback',
          message: `Đã ghi nhận thông tin dự kiến lái thử ${chosenModel?.name} ngày ${testDate}.`,
          detail: `TODO: API /api/v1/test-drives trả về HTTP ${response.status} (cần backend đồng bộ trường email & dữ liệu showroom/xe trong DB). Hiện hệ thống đang hiển thị xác nhận ở chế độ mô phỏng.`,
        });
      }
    } catch {
      setSubmitResult({
        mode: 'todo-fallback',
        message: `Đã ghi nhận thông tin dự kiến lái thử ${chosenModel?.name} ngày ${testDate}.`,
        detail:
          'TODO: Chưa kết nối được máy chủ /api/v1/test-drives. Chưa gửi dữ liệu lên máy chủ thật; vui lòng gắn endpoint API hoạt động trước khi đưa vào vận hành.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (submitResult) {
    return (
      <div className="space-y-4">
        <div
          className="rounded-2xl p-5 border space-y-3"
          style={{
            backgroundColor: 'var(--lv-hdr-input-bg)',
            borderColor: 'var(--lv-hdr-border)',
          }}
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-bold">Đăng ký thành công</h3>
              <p className="text-sm mt-1">{submitResult.message}</p>
            </div>
          </div>

          {submitResult.mode === 'todo-fallback' && submitResult.detail && (
            <div className="flex items-start gap-2.5 rounded-xl p-3 bg-amber-500/15 border border-amber-500/40 text-xs leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <span>{submitResult.detail}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 text-xs">
            <div>
              <span style={{ color: 'var(--lv-hdr-muted)' }}>Khách hàng: </span>
              <strong>{fullName}</strong> ({phone})
            </div>
            <div>
              <span style={{ color: 'var(--lv-hdr-muted)' }}>Mẫu xe: </span>
              <strong>{chosenModel?.name}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--lv-hdr-muted)' }}>Showroom: </span>
              <strong>{chosenShowroom?.name}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--lv-hdr-muted)' }}>Ngày lái thử: </span>
              <strong>{testDate}</strong>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setSubmitResult(null)}
            className="lv-hdr-focus px-4 py-2 rounded-xl border text-sm font-medium cursor-pointer"
            style={{
              borderColor: 'var(--lv-hdr-border)',
              backgroundColor: 'var(--lv-hdr-card-bg)',
            }}
          >
            Đăng ký thêm
          </button>
          <button
            type="button"
            onClick={onClose}
            className="lv-hdr-focus px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--lv-tool-accent)',
              color: 'var(--lv-tool-accent-fg)',
            }}
          >
            Đóng
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {validationError && (
        <div
          role="alert"
          className="rounded-xl px-4 py-2.5 bg-red-500/10 border border-red-500/40 text-red-600 text-xs font-medium"
        >
          {validationError}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="td-fullname" className="block text-xs font-semibold mb-1.5">
            Họ và tên <span className="text-red-500">*</span>
          </label>
          <input
            id="td-fullname"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Nguyễn Văn An"
            className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
              color: 'var(--lv-hdr-text)',
            }}
          />
        </div>

        <div>
          <label htmlFor="td-phone" className="block text-xs font-semibold mb-1.5">
            Số điện thoại <span className="text-red-500">*</span>
          </label>
          <input
            id="td-phone"
            type="tel"
            inputMode="numeric"
            pattern="0[0-9]{9}"
            maxLength={10}
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0901234567"
            className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
              color: 'var(--lv-hdr-text)',
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="td-model" className="block text-xs font-semibold mb-1.5">
            Mẫu xe muốn lái thử <span className="text-red-500">*</span>
          </label>
          <select
            id="td-model"
            value={modelSlug}
            onChange={(e) => setModelSlug(e.target.value)}
            className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
              color: 'var(--lv-hdr-text)',
            }}
          >
            {HEADER_MODELS.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name} ({m.segment} · {formatMillionLabel(m.basePrice)})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="td-showroom" className="block text-xs font-semibold mb-1.5">
            Showroom tiếp đón <span className="text-red-500">*</span>
          </label>
          <select
            id="td-showroom"
            value={showroomId}
            onChange={(e) => setShowroomId(e.target.value)}
            className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
              color: 'var(--lv-hdr-text)',
            }}
          >
            {HEADER_SHOWROOMS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="td-date" className="block text-xs font-semibold mb-1.5">
          Ngày lái thử dự kiến <span className="text-red-500">*</span>
        </label>
        <input
          id="td-date"
          type="date"
          required
          min={todayIso}
          value={testDate}
          onChange={(e) => setTestDate(e.target.value)}
          className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
          style={{
            backgroundColor: 'var(--lv-hdr-input-bg)',
            borderColor: 'var(--lv-hdr-border)',
            color: 'var(--lv-hdr-text)',
          }}
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="lv-hdr-focus w-full py-3 rounded-xl text-sm font-semibold cursor-pointer transition disabled:opacity-60"
        style={{
          backgroundColor: 'var(--lv-tool-accent)',
          color: 'var(--lv-tool-accent-fg)',
        }}
      >
        {submitting ? 'Đang gửi yêu cầu...' : 'Xác nhận đăng ký lái thử'}
      </button>
    </form>
  );
};

/* ==========================================================================
   4. Dự toán chi phí (Tab Tài chính & Tab Bảo hiểm)
   ========================================================================== */
const CostEstimatorView: React.FC<{
  activeTab: CostEstimatorTab;
  initialModelSlug: string | null;
  onChangeTab: (tab: CostEstimatorTab) => void;
}> = ({ activeTab, initialModelSlug, onChangeTab }) => {
  const { finance, insurance } = CUSTOMER_TOOLS_CONFIG;

  const [modelSlug, setModelSlug] = useState(
    () => initialModelSlug || HEADER_MODELS[0]?.slug || '',
  );
  const [downPct, setDownPct] = useState<number>(finance.defaultDownPct);
  const [termMonths, setTermMonths] = useState<number>(finance.defaultTermMonths);
  const [annualRate, setAnnualRate] = useState<number>(finance.defaultAnnualRate);
  const [physicalRate, setPhysicalRate] = useState<number>(insurance.defaultPhysicalRate);

  useEffect(() => {
    if (initialModelSlug) setModelSlug(initialModelSlug);
  }, [initialModelSlug]);

  const selectedModel =
    HEADER_MODELS.find((m) => m.slug === modelSlug) || HEADER_MODELS[0];

  // Công thức trả góp đều hàng tháng: loan = price - down; r = rate / 1200; pay = loan*r / (1 - (1+r)^-n)
  const financeCalc = useMemo(() => {
    const price = selectedModel?.basePrice ?? 0;
    const downAmount = price * (downPct / 100);
    const loanAmount = price - downAmount;
    const monthlyRate = Math.max(0, annualRate) / 1200;
    const monthlyPayment =
      monthlyRate === 0
        ? loanAmount / termMonths
        : (loanAmount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths));
    const totalInterest = Math.max(0, monthlyPayment * termMonths - loanAmount);
    return { price, downAmount, loanAmount, monthlyPayment, totalInterest };
  }, [selectedModel, downPct, termMonths, annualRate]);

  // Dự toán phí bảo hiểm hàng năm từ cấu hình tập trung CUSTOMER_TOOLS_CONFIG.insurance
  const insuranceCalc = useMemo(() => {
    const price = selectedModel?.basePrice ?? 0;
    const seats = selectedModel?.seats ?? 5;
    const physicalFee = price * (physicalRate / 100);
    const tndsFee =
      seats <= 5
        ? insurance.tndsExclVat.upTo5Seats
        : insurance.tndsExclVat.from6To11Seats;
    const totalAnnual = physicalFee + tndsFee;
    return { seats, physicalFee, tndsFee, totalAnnual };
  }, [selectedModel, physicalRate, insurance]);

  return (
    <div className="space-y-5">
      {/* Chuyển đổi giữa Tài chính và Bảo hiểm */}
      <div
        role="tablist"
        aria-label="Chọn loại dự toán"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl border"
        style={{
          backgroundColor: 'var(--lv-hdr-surface-alt)',
          borderColor: 'var(--lv-hdr-border)',
        }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'finance'}
          onClick={() => onChangeTab('finance')}
          className="lv-hdr-focus py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition"
          style={
            activeTab === 'finance'
              ? {
                  backgroundColor: 'var(--lv-tool-accent)',
                  color: 'var(--lv-tool-accent-fg)',
                }
              : { color: 'var(--lv-hdr-muted)' }
          }
        >
          <Calculator className="w-4 h-4" />
          <span>Dự toán tài chính</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'insurance'}
          onClick={() => onChangeTab('insurance')}
          className="lv-hdr-focus py-2 px-3 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition"
          style={
            activeTab === 'insurance'
              ? {
                  backgroundColor: 'var(--lv-tool-accent)',
                  color: 'var(--lv-tool-accent-fg)',
                }
              : { color: 'var(--lv-hdr-muted)' }
          }
        >
          <Shield className="w-4 h-4" />
          <span>Dự toán phí bảo hiểm</span>
        </button>
      </div>

      {/* Chọn mẫu xe chung */}
      <div>
        <label htmlFor="cost-model-select" className="block text-xs font-semibold mb-1.5">
          Chọn mẫu xe
        </label>
        <select
          id="cost-model-select"
          value={modelSlug}
          onChange={(e) => setModelSlug(e.target.value)}
          className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
          style={{
            backgroundColor: 'var(--lv-hdr-input-bg)',
            borderColor: 'var(--lv-hdr-border)',
            color: 'var(--lv-hdr-text)',
          }}
        >
          {HEADER_MODELS.map((m) => (
            <option key={m.slug} value={m.slug}>
              {m.name} — {formatVndCurrency(m.basePrice)} ({m.seats} chỗ)
            </option>
          ))}
        </select>
      </div>

      {activeTab === 'finance' ? (
        <div className="space-y-4">
          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <label htmlFor="fin-down-slider">Tỷ lệ trả trước</label>
              <span style={{ color: 'var(--lv-tool-accent-text)' }}>
                {downPct}% ({formatVndCurrency(financeCalc.downAmount)})
              </span>
            </div>
            <input
              id="fin-down-slider"
              type="range"
              min={finance.minDownPct}
              max={finance.maxDownPct}
              step={finance.stepDownPct}
              value={downPct}
              onChange={(e) => setDownPct(Number(e.target.value))}
              className="lv-hdr-focus w-full accent-[#0B63CE] cursor-pointer"
            />
            <div className="flex justify-between text-[11px]" style={{ color: 'var(--lv-hdr-muted)' }}>
              <span>{finance.minDownPct}%</span>
              <span>{finance.maxDownPct}%</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5">
                <label htmlFor="fin-term-slider">Thời hạn vay</label>
                <span style={{ color: 'var(--lv-tool-accent-text)' }}>
                  {termMonths} tháng
                </span>
              </div>
              <input
                id="fin-term-slider"
                type="range"
                min={finance.minTermMonths}
                max={finance.maxTermMonths}
                step={finance.stepTermMonths}
                value={termMonths}
                onChange={(e) => setTermMonths(Number(e.target.value))}
                className="lv-hdr-focus w-full accent-[#0B63CE] cursor-pointer"
              />
              <div className="flex justify-between text-[11px]" style={{ color: 'var(--lv-hdr-muted)' }}>
                <span>{finance.minTermMonths} tháng</span>
                <span>{finance.maxTermMonths} tháng</span>
              </div>
            </div>

            <div>
              <label htmlFor="fin-rate-input" className="block text-xs font-semibold mb-1.5">
                Lãi suất dự kiến (%/năm)
              </label>
              <input
                id="fin-rate-input"
                type="number"
                min={finance.minRate}
                max={finance.maxRate}
                step={finance.rateStep}
                value={annualRate}
                onChange={(e) => setAnnualRate(Math.max(0, Number(e.target.value) || 0))}
                className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2 text-sm tabular-nums"
                style={{
                  backgroundColor: 'var(--lv-hdr-input-bg)',
                  borderColor: 'var(--lv-hdr-border)',
                  color: 'var(--lv-hdr-text)',
                }}
              />
            </div>
          </div>

          <div
            className="rounded-2xl p-4 sm:p-5 border space-y-3"
            style={{
              backgroundColor: 'var(--lv-tool-accent-tint)',
              borderColor: 'var(--lv-hdr-border)',
            }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--lv-hdr-muted)' }}>
                Trả góp hàng tháng (ước tính)
              </span>
              <span
                className="text-2xl sm:text-3xl font-extrabold tabular-nums"
                style={{ color: 'var(--lv-tool-accent-text)' }}
              >
                {formatVndCurrency(financeCalc.monthlyPayment)}
              </span>
            </div>

            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t text-xs"
              style={{ borderColor: 'var(--lv-hdr-border)' }}
            >
              <div>
                <div style={{ color: 'var(--lv-hdr-muted)' }}>Giá xe niêm yết</div>
                <div className="font-bold mt-0.5 tabular-nums">{formatVndCurrency(financeCalc.price)}</div>
              </div>
              <div>
                <div style={{ color: 'var(--lv-hdr-muted)' }}>Tiền trả trước</div>
                <div className="font-bold mt-0.5 tabular-nums">{formatVndCurrency(financeCalc.downAmount)}</div>
              </div>
              <div>
                <div style={{ color: 'var(--lv-hdr-muted)' }}>Số tiền vay</div>
                <div className="font-bold mt-0.5 tabular-nums">{formatVndCurrency(financeCalc.loanAmount)}</div>
              </div>
              <div>
                <div style={{ color: 'var(--lv-hdr-muted)' }}>Tổng lãi dự kiến</div>
                <div className="font-bold mt-0.5 tabular-nums">{formatVndCurrency(financeCalc.totalInterest)}</div>
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--lv-hdr-muted)' }}>
            Lưu ý: Kết quả trên chỉ mang tính chất ước tính, chưa bao gồm lệ phí trước bạ, phí biển số và bảo hiểm. Lãi suất thực tế phụ thuộc vào ngân hàng tại thời điểm giải ngân.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label htmlFor="ins-physical-rate" className="block text-xs font-semibold mb-1.5">
              Tỷ lệ bảo hiểm vật chất xe
            </label>
            <select
              id="ins-physical-rate"
              value={physicalRate}
              onChange={(e) => setPhysicalRate(Number(e.target.value))}
              className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
              style={{
                backgroundColor: 'var(--lv-hdr-input-bg)',
                borderColor: 'var(--lv-hdr-border)',
                color: 'var(--lv-hdr-text)',
              }}
            >
              {insurance.physicalRates.map((rate) => (
                <option key={rate} value={rate}>
                  {rate.toLocaleString('vi-VN')}% giá trị xe / năm
                </option>
              ))}
            </select>
          </div>

          <div
            className="rounded-2xl p-4 sm:p-5 border space-y-3 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <span style={{ color: 'var(--lv-hdr-muted)' }}>
                Bảo hiểm vật chất ({physicalRate.toLocaleString('vi-VN')}%)
              </span>
              <strong className="tabular-nums">{formatVndCurrency(insuranceCalc.physicalFee)}</strong>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span style={{ color: 'var(--lv-hdr-muted)' }}>
                Bảo hiểm TNDS bắt buộc ({insuranceCalc.seats} chỗ, chưa gồm VAT)
              </span>
              <strong className="tabular-nums">{formatVndCurrency(insuranceCalc.tndsFee)}</strong>
            </div>

            <div
              className="flex flex-wrap items-baseline justify-between gap-2 pt-3 border-t"
              style={{ borderColor: 'var(--lv-hdr-border)' }}
            >
              <span className="font-semibold">Tổng phí bảo hiểm dự kiến / năm</span>
              <span
                className="text-2xl font-extrabold tabular-nums"
                style={{ color: 'var(--lv-tool-accent-text)' }}
              >
                {formatVndCurrency(insuranceCalc.totalAnnual)}
              </span>
            </div>
          </div>

          <p className="text-xs leading-relaxed" style={{ color: 'var(--lv-hdr-muted)' }}>
            Lưu ý: Số liệu chỉ mang tính chất tham khảo, báo giá chính thức do công ty bảo hiểm cung cấp.
          </p>
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
   5. Liên hệ đại lý
   ========================================================================== */
const ShowroomsView: React.FC<{
  onSelectTestDrive: (showroomId: string) => void;
  onSelectVr: (showroomId: string) => void;
}> = ({ onSelectTestDrive, onSelectVr }) => {
  const [area, setArea] = useState<ShowroomCityArea>('Tất cả');

  const visibleShowrooms = useMemo(
    () =>
      area === 'Tất cả'
        ? HEADER_SHOWROOMS
        : HEADER_SHOWROOMS.filter((s) => s.city === area),
    [area],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc theo khu vực">
        {SHOWROOM_AREAS.map((city) => {
          const active = city === area;
          return (
            <button
              key={city}
              type="button"
              onClick={() => setArea(city)}
              className="lv-hdr-focus px-4 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition"
              style={
                active
                  ? {
                      backgroundColor: 'var(--lv-tool-accent)',
                      borderColor: 'var(--lv-tool-accent)',
                      color: 'var(--lv-tool-accent-fg)',
                    }
                  : {
                      backgroundColor: 'var(--lv-hdr-card-bg)',
                      borderColor: 'var(--lv-hdr-border)',
                      color: 'var(--lv-hdr-text)',
                    }
              }
            >
              {city}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleShowrooms.map((sr) => (
          <div
            key={sr.id}
            className="rounded-2xl p-4 border flex flex-col justify-between gap-3"
            style={{
              backgroundColor: 'var(--lv-hdr-card-bg)',
              borderColor: 'var(--lv-hdr-border)',
            }}
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-base">{sr.name}</h3>
                <span
                  className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full"
                  style={{
                    backgroundColor: 'var(--lv-tool-accent-tint)',
                    color: 'var(--lv-tool-accent-text)',
                  }}
                >
                  {sr.city}
                </span>
              </div>
              <p className="text-xs flex items-start gap-1.5" style={{ color: 'var(--lv-hdr-muted)' }}>
                <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{sr.address}</span>
              </p>
              <p className="text-xs flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--lv-tool-accent-text)' }} />
                <a
                  href={`tel:${sr.hotline.replace(/\s+/g, '')}`}
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--lv-tool-accent-text)' }}
                >
                  {sr.hotline}
                </a>
                <span style={{ color: 'var(--lv-hdr-muted)' }}>· {sr.openHours}</span>
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t" style={{ borderColor: 'var(--lv-hdr-hairline)' }}>
              <button
                type="button"
                onClick={() => onSelectTestDrive(sr.id)}
                className="lv-hdr-focus px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer transition"
                style={{
                  backgroundColor: 'var(--lv-tool-accent)',
                  color: 'var(--lv-tool-accent-fg)',
                }}
              >
                Đăng ký lái thử
              </button>
              <button
                type="button"
                onClick={() => onSelectVr(sr.id)}
                className="lv-hdr-focus px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition"
                style={{
                  borderColor: 'var(--lv-hdr-border)',
                  backgroundColor: 'var(--lv-hdr-surface-alt)',
                }}
              >
                Xem VR Showroom
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ==========================================================================
   6. So sánh xe
   ========================================================================== */
const CompareModelsView: React.FC = () => {
  const [slugA, setSlugA] = useState(HEADER_MODELS[2]?.slug || HEADER_MODELS[0]?.slug || '');
  const [slugB, setSlugB] = useState(HEADER_MODELS[3]?.slug || HEADER_MODELS[1]?.slug || '');

  const modelA = HEADER_MODELS.find((m) => m.slug === slugA) || HEADER_MODELS[0];
  const modelB = HEADER_MODELS.find((m) => m.slug === slugB) || HEADER_MODELS[1];

  const rows: { label: string; getVal: (m?: HeaderCarModel) => string }[] = [
    {
      label: 'Giá bán',
      getVal: (m) => (m ? formatVndCurrency(m.basePrice) : MISSING_SPEC_TEXT),
    },
    {
      label: 'Phân khúc',
      getVal: (m) => (m ? m.segment : MISSING_SPEC_TEXT),
    },
    {
      label: 'Quãng đường',
      getVal: (m) => (m && m.rangeKm !== null ? `${m.rangeKm} km` : MISSING_SPEC_TEXT),
    },
    {
      label: 'Công suất',
      getVal: (m) => (m && m.powerHp !== null ? `${m.powerHp} HP` : MISSING_SPEC_TEXT),
    },
    {
      label: 'Số chỗ',
      getVal: (m) => (m ? `${m.seats} chỗ` : MISSING_SPEC_TEXT),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="compare-select-a" className="block text-xs font-semibold mb-1.5">
            Mẫu xe thứ nhất
          </label>
          <select
            id="compare-select-a"
            value={slugA}
            onChange={(e) => setSlugA(e.target.value)}
            className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
              color: 'var(--lv-hdr-text)',
            }}
          >
            {HEADER_MODELS.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="compare-select-b" className="block text-xs font-semibold mb-1.5">
            Mẫu xe thứ hai
          </label>
          <select
            id="compare-select-b"
            value={slugB}
            onChange={(e) => setSlugB(e.target.value)}
            className="lv-hdr-focus w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--lv-hdr-input-bg)',
              borderColor: 'var(--lv-hdr-border)',
              color: 'var(--lv-hdr-text)',
            }}
          >
            {HEADER_MODELS.map((m) => (
              <option key={m.slug} value={m.slug}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className="rounded-2xl border overflow-x-auto"
        style={{ borderColor: 'var(--lv-hdr-border)' }}
      >
        <table className="w-full text-left text-sm border-collapse">
          <thead>
            <tr style={{ backgroundColor: 'var(--lv-hdr-surface-alt)' }}>
              <th scope="col" className="px-4 py-3 text-xs font-semibold uppercase tracking-wider">
                Thông số
              </th>
              <th scope="col" className="px-4 py-3 font-bold">
                {modelA?.name}
              </th>
              <th scope="col" className="px-4 py-3 font-bold">
                {modelB?.name}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.label}
                className="border-t"
                style={{ borderColor: 'var(--lv-hdr-border)' }}
              >
                <th
                  scope="row"
                  className="px-4 py-3 text-xs font-semibold"
                  style={{ color: 'var(--lv-hdr-muted)' }}
                >
                  {row.label}
                </th>
                <td className="px-4 py-3 font-semibold tabular-nums">{row.getVal(modelA)}</td>
                <td className="px-4 py-3 font-semibold tabular-nums">{row.getVal(modelB)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ==========================================================================
   7. VR Showroom 360°
   ========================================================================== */
const VrShowroomView: React.FC<{
  initialShowroomId: string | null;
  onBookShowroom: (showroomId: string) => void;
}> = ({ initialShowroomId, onBookShowroom }) => {
  const [selectedId, setSelectedId] = useState(
    () => initialShowroomId || HEADER_SHOWROOMS[0]?.id || '',
  );

  useEffect(() => {
    if (initialShowroomId) setSelectedId(initialShowroomId);
  }, [initialShowroomId]);

  const activeShowroom: HeaderShowroomItem =
    HEADER_SHOWROOMS.find((s) => s.id === selectedId) || HEADER_SHOWROOMS[0];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {HEADER_SHOWROOMS.map((sr) => {
          const active = sr.id === activeShowroom.id;
          return (
            <button
              key={sr.id}
              type="button"
              onClick={() => setSelectedId(sr.id)}
              className="lv-hdr-focus text-left rounded-xl p-3 border cursor-pointer transition"
              style={
                active
                  ? {
                      backgroundColor: 'var(--lv-tool-accent-tint)',
                      borderColor: 'var(--lv-tool-accent)',
                    }
                  : {
                      backgroundColor: 'var(--lv-hdr-card-bg)',
                      borderColor: 'var(--lv-hdr-border)',
                    }
              }
            >
              <div className="text-xs font-bold">{sr.name}</div>
              <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--lv-hdr-muted)' }}>
                {sr.address}
              </div>
            </button>
          );
        })}
      </div>

      <div
        className="aspect-[16/9] w-full rounded-2xl border overflow-hidden flex items-center justify-center"
        style={{
          backgroundColor: 'var(--lv-hdr-surface-alt)',
          borderColor: 'var(--lv-hdr-border)',
        }}
      >
        {activeShowroom.vrUrl ? (
          <iframe
            src={activeShowroom.vrUrl}
            title={`Tham quan VR 360° ${activeShowroom.name}`}
            className="w-full h-full border-0"
            allowFullScreen
            loading="lazy"
          />
        ) : (
          <div className="p-6 text-center max-w-md space-y-3">
            <div
              className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
              style={{
                backgroundColor: 'var(--lv-tool-accent-tint)',
                color: 'var(--lv-tool-accent-text)',
              }}
            >
              <Eye className="w-6 h-6" />
            </div>
            <div className="text-lg font-extrabold">Sắp ra mắt</div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--lv-hdr-muted)' }}>
              Không gian tham quan VR 360° của <strong>{activeShowroom.name}</strong> hiện đang hoàn thiện (trường <code>vrUrl</code> chưa có dữ liệu).
            </p>
            <button
              type="button"
              onClick={() => onBookShowroom(activeShowroom.id)}
              className="lv-hdr-focus inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--lv-tool-accent)',
                color: 'var(--lv-tool-accent-fg)',
              }}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Đặt lịch tham quan trực tiếp</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/* ==========================================================================
   8. Tìm kiếm trực tiếp
   ========================================================================== */
const SearchModelsView: React.FC<{
  onSelectModel: (modelSlug: string) => void;
}> = ({ onSelectModel }) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HEADER_MODELS;
    return HEADER_MODELS.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.segment.toLowerCase().includes(q) ||
        m.bodyType.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="hdr-modal-search-input" className="block text-xs font-semibold mb-1.5">
          Nhập tên mẫu xe hoặc phân khúc
        </label>
        <div
          className="flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5"
          style={{
            backgroundColor: 'var(--lv-hdr-input-bg)',
            borderColor: 'var(--lv-hdr-border)',
          }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--lv-hdr-muted)' }} />
          <input
            id="hdr-modal-search-input"
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="VD: LV-Mini M4, Đô thị, Gia đình, Hiệu năng..."
            className="w-full bg-transparent text-sm focus:outline-none"
            style={{ color: 'var(--lv-hdr-text)' }}
          />
        </div>
      </div>

      <div className="max-h-80 overflow-y-auto">
        {filtered.map((m) => (
          <button
            key={m.slug}
            type="button"
            onClick={() => onSelectModel(m.slug)}
            className="lv-hdr-focus w-full flex items-center justify-between gap-3 py-3 px-2 text-left rounded-xl cursor-pointer transition hover:opacity-90 border-b last:border-b-0"
            style={{ borderColor: 'var(--lv-hdr-hairline)' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-16 h-10 rounded-lg bg-white/90 border border-slate-200/60 flex items-center justify-center p-1 shrink-0">
                {m.image ? (
                  <img src={m.image} alt={m.name} className="w-full h-full object-contain" />
                ) : (
                  <CarFront className="w-5 h-5 text-slate-400" />
                )}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-sm truncate">{m.name}</div>
                <div className="text-xs truncate" style={{ color: 'var(--lv-hdr-muted)' }}>
                  {m.segment} · {m.seats} chỗ
                </div>
              </div>
            </div>
            <span
              className="text-xs font-bold shrink-0"
              style={{ color: 'var(--lv-tool-accent-text)' }}
            >
              {formatMillionLabel(m.basePrice)}
            </span>
          </button>
        ))}

        {filtered.length === 0 && (
          <div className="py-8 text-center text-sm" style={{ color: 'var(--lv-hdr-muted)' }}>
            Không tìm thấy mẫu xe phù hợp với “{query}”.
          </div>
        )}
      </div>
    </div>
  );
};
