import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Search } from 'lucide-react';
import { authApi, formatVnd, ordersApi } from '../services/apiClient';
import { DepositOrder, User } from '../types/api';

interface MyOrdersPageProps {
  user: User | null;
  onLogout: () => void;
  mode?: 'MY_ORDERS' | 'TRACK';
}

export const MyOrdersPage: React.FC<MyOrdersPageProps> = ({
  user,
  onLogout,
  mode = 'MY_ORDERS',
}) => {
  const [orders, setOrders] = useState<DepositOrder[]>([]);
  const [trackCode, setTrackCode] = useState('VF-20261112-9832');
  const [trackedOrder, setTrackedOrder] = useState<DepositOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (mode === 'MY_ORDERS' && user) {
      ordersApi
        .getMyOrders()
        .then(setOrders)
        .catch(() => setOrders([]));
    }
  }, [mode, user]);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTrackedOrder(null);
    try {
      const data = await ordersApi.trackByNumber(trackCode.trim());
      setTrackedOrder(data);
    } catch {
      setError(`Không tìm thấy đơn đặt cọc với mã "${trackCode}".`);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0D10] text-white pt-28 pb-20 px-6 lg:px-16">
      <div className="max-w-4xl mx-auto">
        {user && mode === 'MY_ORDERS' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-8 mb-8 border-b border-white/10">
            <div>
              <span className="text-xs uppercase tracking-[0.2em] text-blue-400">
                Tài khoản thành viên ({user.role})
              </span>
              <h1 className="font-serif text-4xl mt-1">{user.fullName}</h1>
              <p className="text-xs text-slate-400 mt-1">{user.email}</p>
            </div>
            <button
              onClick={() => {
                authApi.logout();
                onLogout();
                navigate('/');
              }}
              className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-full border border-white/20 hover:border-white text-xs self-start"
            >
              <LogOut className="w-4 h-4" />
              <span>Đăng xuất</span>
            </button>
          </div>
        )}

        {/* Public Order Tracking Box */}
        <div className="bg-[#141820] border border-white/10 rounded-3xl p-7 mb-10">
          <h2 className="font-serif text-3xl mb-2">Tra cứu đơn đặt cọc</h2>
          <p className="text-xs text-slate-400 mb-5">
            Nhập mã đơn hàng (định dạng VF-YYYYMMDD-XXXX) để kiểm tra tình trạng thanh toán và Showroom bàn giao.
          </p>

          <form onSubmit={handleTrack} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={trackCode}
              onChange={(e) => setTrackCode(e.target.value)}
              placeholder="Ví dụ: VF-20261112-9832"
              className="flex-1 bg-[#0B0D10] border border-white/15 rounded-full px-5 py-3 text-sm text-white focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="px-7 py-3 rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-xs font-semibold tracking-wider inline-flex items-center justify-center space-x-2 transition"
            >
              <Search className="w-4 h-4" />
              <span>Tra cứu</span>
            </button>
          </form>

          {error && <div className="mt-4 text-xs text-red-400">{error}</div>}

          {trackedOrder && (
            <div className="mt-6 pt-6 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-slate-400">Mã đơn</div>
                <div className="font-mono text-sm text-blue-400 font-semibold mt-0.5">
                  {trackedOrder.orderNumber}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Trạng thái</div>
                <div className="font-semibold text-emerald-400 mt-0.5">{trackedOrder.status}</div>
              </div>
              <div>
                <div className="text-slate-400">Mẫu xe & Phiên bản</div>
                <div className="text-white mt-0.5">
                  {trackedOrder.model?.name} — {trackedOrder.variant?.name}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Tiền cọc / Giá xe</div>
                <div className="text-white mt-0.5">
                  {formatVnd(trackedOrder.depositAmount)} / {formatVnd(trackedOrder.totalCarPrice)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* User Orders List */}
        {mode === 'MY_ORDERS' && user && (
          <div>
            <h3 className="font-serif text-3xl mb-4">Đơn đặt cọc của tôi</h3>
            {orders.length === 0 ? (
              <div className="bg-[#141820] border border-white/10 rounded-2xl p-8 text-center text-sm text-slate-400">
                Bạn chưa có đơn đặt cọc nào hoặc Backend Database chưa kết nối.
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-[#141820] border border-white/10 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <div className="font-mono text-xs text-blue-400">{order.orderNumber}</div>
                      <div className="font-serif text-2xl mt-1">
                        {order.model?.name} ({order.color?.colorName})
                      </div>
                      <div className="text-xs text-slate-400 mt-1">
                        Showroom nhận xe: {order.showroom?.name}
                      </div>
                    </div>
                    <div className="text-left sm:text-right">
                      <span className="inline-block px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold">
                        {order.status}
                      </span>
                      <div className="text-sm font-semibold mt-2">
                        Cọc: {formatVnd(order.depositAmount)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
