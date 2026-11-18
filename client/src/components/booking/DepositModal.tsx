import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { formatVnd, locationsApi, ordersApi } from '../../services/apiClient';
import { Showroom, VehicleColor, VehicleModel, VehicleVariant } from '../../types/api';

interface DepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  vehicle: VehicleModel;
  variant: VehicleVariant;
  color: VehicleColor;
}

export const DepositModal: React.FC<DepositModalProps> = ({
  isOpen,
  onClose,
  vehicle,
  variant,
  color,
}) => {
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [showroomId, setShowroomId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [citizenId, setCitizenId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'VNPAY' | 'BANK_TRANSFER'>('VNPAY');
  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<{
    orderNumber: string;
    message: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const depositAmount = vehicle.category === 'MINI_4P' ? 10000000 : 15000000;
  const totalCarPrice = Number(variant.price) + Number(color.extraPrice || 0);

  useEffect(() => {
    if (!isOpen) return;
    locationsApi.getShowrooms().then((list) => {
      setShowrooms(list);
      if (list.length > 0 && !showroomId) setShowroomId(list[0].id);
    });
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await ordersApi.createDeposit({
        customerName,
        customerPhone,
        customerEmail,
        citizenId: citizenId || undefined,
        modelId: vehicle.id,
        variantId: variant.id,
        colorId: color.id,
        showroomId,
        depositAmount,
        paymentMethod,
      });

      if (res.paymentUrl) {
        // Redirect directly to real VNPay Sandbox URL
        window.location.href = res.paymentUrl;
        return;
      }

      setCreatedOrder({
        orderNumber: res.orderNumber,
        message: res.message,
      });
    } catch (err: any) {
      setErrorMsg(err.response?.data?.message || 'Không thể khởi tạo đơn cọc. Vui lòng kiểm tra thông tin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setCreatedOrder(null);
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
          className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="bg-[#0E1117] border border-white/15 rounded-3xl max-w-xl w-full p-7 sm:p-9 text-white relative shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <button
              onClick={handleClose}
              className="absolute top-6 right-6 text-slate-400 hover:text-white p-1"
            >
              <X className="w-5 h-5" />
            </button>

            {createdOrder ? (
              <div className="py-8 text-center space-y-4">
                <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
                <h3 className="font-serif text-3xl">Đã tạo đơn đặt cọc</h3>
                <div className="inline-block px-4 py-2 rounded-xl bg-white/10 font-mono text-sm text-blue-300">
                  Mã đơn: {createdOrder.orderNumber}
                </div>
                <p className="text-sm text-slate-300 max-w-md mx-auto">
                  {createdOrder.message}
                </p>
                <button
                  onClick={handleClose}
                  className="px-8 py-3 rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-xs font-semibold tracking-wider transition"
                >
                  Đóng cửa sổ
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center space-x-2 text-blue-400 text-xs uppercase tracking-[0.2em] font-semibold">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Đặt cọc chính hãng</span>
                </div>
                <h3 className="font-serif text-3xl mt-1 mb-5">Xác nhận đặt cọc xe</h3>

                {/* Order Summary */}
                <div className="bg-[#161B24] rounded-2xl p-4 border border-white/10 mb-6 space-y-2.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Mẫu xe & Phiên bản:</span>
                    <span className="font-semibold text-white">
                      {vehicle.name} — {variant.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Màu ngoại thất:</span>
                    <span className="font-semibold text-blue-400">{color.colorName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Tổng giá xe:</span>
                    <span className="text-white">{formatVnd(totalCarPrice)}</span>
                  </div>
                  <div className="flex justify-between pt-2.5 border-t border-white/10 text-sm">
                    <span className="font-semibold text-white">Tiền đặt cọc cần thanh toán:</span>
                    <span className="font-bold text-blue-400 font-mono">
                      {formatVnd(depositAmount)}
                    </span>
                  </div>
                </div>

                {errorMsg && (
                  <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs">
                    {errorMsg}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                        Họ tên chủ xe *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Trần Thị Ngọc Quyên"
                        className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                        Số điện thoại *
                      </label>
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="0988776655"
                        className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                        Email nhận hợp đồng *
                      </label>
                      <input
                        type="email"
                        required
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="khachhang@gmail.com"
                        className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                        Số CCCD / Định danh
                      </label>
                      <input
                        type="text"
                        value={citizenId}
                        onChange={(e) => setCitizenId(e.target.value)}
                        placeholder="079204012345"
                        className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                      Showroom nhận bàn giao xe *
                    </label>
                    <select
                      value={showroomId}
                      onChange={(e) => setShowroomId(e.target.value)}
                      className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                    >
                      {showrooms.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} — {s.city}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 uppercase tracking-wider mb-2">
                      Phương thức thanh toán
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('VNPAY')}
                        className={`p-3 rounded-xl border text-left transition ${
                          paymentMethod === 'VNPAY'
                            ? 'bg-blue-600/20 border-blue-500 text-white'
                            : 'bg-[#161B24] border-white/10 text-slate-400'
                        }`}
                      >
                        <div className="font-semibold">Cổng VNPay</div>
                        <div className="text-[11px] opacity-80 mt-0.5">ATM / QR / Thẻ quốc tế</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('BANK_TRANSFER')}
                        className={`p-3 rounded-xl border text-left transition ${
                          paymentMethod === 'BANK_TRANSFER'
                            ? 'bg-blue-600/20 border-blue-500 text-white'
                            : 'bg-[#161B24] border-white/10 text-slate-400'
                        }`}
                      >
                        <div className="font-semibold">Chuyển khoản</div>
                        <div className="text-[11px] opacity-80 mt-0.5">Giữ mã đơn cọc 24h</div>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-4 rounded-full bg-[#0066CC] hover:bg-[#0077EE] disabled:opacity-50 text-white text-xs font-semibold tracking-widest uppercase transition shadow-lg shadow-[#0066CC]/30 mt-2"
                  >
                    {submitting
                      ? 'Đang tạo đơn & kết nối...'
                      : paymentMethod === 'VNPAY'
                      ? 'Thanh toán qua VNPay Gateway'
                      : 'Xác nhận giữ chỗ đặt cọc'}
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
