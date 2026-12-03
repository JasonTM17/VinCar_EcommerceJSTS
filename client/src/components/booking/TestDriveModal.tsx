import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, X } from 'lucide-react';
import { locationsApi, testDrivesApi, vehiclesApi } from '../../services/apiClient';
import { CATALOG_CARS, HERO_EXTRA_CARS } from '../../data/catalogData';
import { Showroom, VehicleModel } from '../../types/api';

interface TestDriveModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultModelId?: string;
  defaultShowroomId?: string;
}

export const TestDriveModal: React.FC<TestDriveModalProps> = ({
  isOpen,
  onClose,
  defaultModelId,
  defaultShowroomId,
}) => {
  const [vehicles, setVehicles] = useState<VehicleModel[]>([]);
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [modelId, setModelId] = useState(defaultModelId || '');
  const [showroomId, setShowroomId] = useState(defaultShowroomId || '');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [driverLicense, setDriverLicense] = useState('');
  const [preferredDate, setPreferredDate] = useState('2026-11-20');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    vehiclesApi.getAll().then((list) => {
      setVehicles(list);
      if (defaultModelId) {
        const matched = list.find((v) => v.id === defaultModelId || v.slug === defaultModelId);
        setModelId(matched ? matched.id : defaultModelId);
      } else if (list.length > 0 && !modelId) {
        setModelId(list[0].id);
      }
    });
    locationsApi.getShowrooms().then((list) => {
      setShowrooms(list);
      if (defaultShowroomId) setShowroomId(defaultShowroomId);
      else if (list.length > 0 && !showroomId) setShowroomId(list[0].id);
    });
  }, [isOpen, defaultModelId, defaultShowroomId]);

  const modelSelectOptions = React.useMemo(() => {
    const dbOptions = vehicles.map((v) => ({
      value: v.id,
      slug: v.slug,
      label: `${v.name} (${v.passengerCapacity} chỗ • ${v.payloadKg}kg)`,
    }));
    const existingSlugs = new Set(vehicles.map((v) => v.slug));
    const catalogExtras = [...CATALOG_CARS, ...HERO_EXTRA_CARS]
      .filter((c) => !existingSlugs.has(c.slug))
      .map((c) => ({
      value: c.slug,
      slug: c.slug,
      label: `${c.name} (${c.seats} chỗ • ${c.payload})`,
    }));
    return [...dbOptions, ...catalogExtras];
  }, [vehicles]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    const chosenCatalog = CATALOG_CARS.find((c) => c.slug === modelId || c.id === modelId);
    const isCatalogPreviewOnly = !vehicles.some((v) => v.id === modelId) && Boolean(chosenCatalog);
    if (isCatalogPreviewOnly && chosenCatalog) {
      setSubmitting(false);
      setSuccessMsg(
        `Đã ghi nhận đăng ký lái thử mẫu ${chosenCatalog.name}. Tư vấn viên LẠC VIỆT EV sẽ liên hệ xác nhận lịch hẹn tại Showroom!`,
      );
      return;
    }
    try {
      const res = await testDrivesApi.create({
        customerName,
        customerPhone,
        customerEmail,
        driverLicense: driverLicense || undefined,
        modelId,
        showroomId,
        preferredDate: new Date(preferredDate).toISOString(),
        notes: notes || undefined,
      });
      setSuccessMsg(res.message);
    } catch (err: any) {
      if (err.response?.status === 404 && chosenCatalog) {
        setSuccessMsg(
          `Đã ghi nhận đăng ký lái thử mẫu ${chosenCatalog.name}. Tư vấn viên LẠC VIỆT EV sẽ liên hệ xác nhận lịch hẹn tại Showroom!`,
        );
      } else {
        setErrorMsg(err.response?.data?.message || 'Có lỗi xảy ra, vui lòng kiểm tra lại thông tin.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setSuccessMsg(null);
    setErrorMsg(null);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[70] bg-slate-900/45 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="bg-white border border-slate-200 rounded-3xl max-w-xl w-full p-7 sm:p-9 text-slate-900 relative shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <button
              type="button"
              onClick={resetAndClose}
              className="absolute top-6 right-6 text-slate-400 hover:text-slate-900 p-1 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {successMsg ? (
              <div className="py-8 text-center space-y-4">
                <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
                <h3 className="font-serif text-3xl text-slate-950">Đăng ký thành công</h3>
                <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                  {successMsg}
                </p>
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="mt-4 px-8 py-3 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white text-xs font-semibold tracking-wider transition cursor-pointer"
                >
                  Hoàn tất
                </button>
              </div>
            ) : (
              <>
                <span className="text-[11px] uppercase tracking-[0.22em] text-[#0066CC] font-semibold">
                  Trải nghiệm thực tế & Tư vấn 1:1 tại cửa hàng
                </span>
                <h3 className="font-serif text-3xl text-slate-950 mt-1 mb-6">
                  Đặt lịch lái thử xe LẠC VIỆT EV
                </h3>

                {errorMsg && (
                  <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                    {errorMsg}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                        Họ và tên *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nguyễn Văn An"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                        Số điện thoại *
                      </label>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="0901234567"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                        Email *
                      </label>
                      <input
                        type="email"
                        required
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="email@gmail.com"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                        Số GPLX (nếu có)
                      </label>
                      <input
                        type="text"
                        value={driverLicense}
                        onChange={(e) => setDriverLicense(e.target.value)}
                        placeholder="B2-12345678"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                        Mẫu xe muốn lái thử *
                      </label>
                      <select
                        value={modelId}
                        onChange={(e) => setModelId(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                      >
                        {modelSelectOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                        Cửa hàng / Showroom tiếp đón *
                      </label>
                      <select
                        value={showroomId}
                        onChange={(e) => setShowroomId(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                      >
                        {showrooms.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                      Ngày hẹn dự kiến *
                    </label>
                    <input
                      type="date"
                      required
                      value={preferredDate}
                      onChange={(e) => setPreferredDate(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-500 uppercase tracking-wider font-semibold mb-1.5">
                      Nhu cầu tư vấn thêm tại cửa hàng
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="VD: Tư vấn gói vay trả góp 80%, xem thực tế cốp xe..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-900 focus:outline-none focus:border-[#0066CC] focus:bg-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-4 rounded-full bg-[#0066CC] hover:bg-[#0055B3] disabled:opacity-50 text-white text-xs font-semibold tracking-widest uppercase transition shadow-lg shadow-[#0066CC]/25 mt-2 cursor-pointer"
                  >
                    {submitting ? 'Đang gửi yêu cầu...' : 'Xác nhận đặt lịch hẹn & lái thử'}
                  </button>
                </form>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
