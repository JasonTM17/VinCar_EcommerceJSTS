import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { ordersApi } from '../services/apiClient';

export const PaymentResultPage: React.FC = () => {
  const location = useLocation();
  const [status, setStatus] = useState<'LOADING' | 'SUCCESS' | 'FAILED'>('LOADING');
  const [result, setResult] = useState<{
    orderNumber?: string;
    transactionId?: string;
    message?: string;
  }>({});

  useEffect(() => {
    if (!location.search) {
      setStatus('FAILED');
      setResult({ message: 'Không tìm thấy thông tin giao dịch VNPay.' });
      return;
    }

    ordersApi
      .verifyPaymentReturn(location.search)
      .then((res) => {
        setStatus(res.success ? 'SUCCESS' : 'FAILED');
        setResult(res);
      })
      .catch(() => {
        setStatus('FAILED');
        setResult({ message: 'Lỗi xác thực kết quả thanh toán từ máy chủ.' });
      });
  }, [location.search]);

  return (
    <div className="min-h-screen bg-black text-white pt-28 pb-20 px-6 flex items-center justify-center">
      <div className="max-w-lg w-full bg-[#0E1117] border border-white/15 rounded-3xl p-8 sm:p-10 text-center space-y-6">
        {status === 'LOADING' ? (
          <div className="py-10 text-slate-400 text-sm">
            Đang xác thực chữ ký giao dịch từ cổng VNPay...
          </div>
        ) : status === 'SUCCESS' ? (
          <>
            <CheckCircle2 className="w-16 h-16 text-emerald-400 mx-auto" />
            <h1 className="font-serif text-4xl">Đặt cọc thành công</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{result.message}</p>
            <div className="bg-[#161B24] rounded-2xl p-4 text-xs space-y-2 border border-white/10">
              <div className="flex justify-between">
                <span className="text-slate-400">Mã đơn đặt cọc:</span>
                <span className="font-mono font-semibold text-blue-400">{result.orderNumber}</span>
              </div>
              {result.transactionId && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Mã giao dịch VNPay:</span>
                  <span className="font-mono text-white">{result.transactionId}</span>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <XCircle className="w-16 h-16 text-red-400 mx-auto" />
            <h1 className="font-serif text-4xl">Thanh toán chưa hoàn tất</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{result.message}</p>
          </>
        )}

        <div className="pt-2 flex flex-wrap justify-center gap-3">
          <Link
            to="/track-order"
            className="px-6 py-3 rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-xs font-semibold tracking-wider transition"
          >
            Tra cứu đơn hàng
          </Link>
          <Link
            to="/"
            className="px-6 py-3 rounded-full border border-white/25 hover:border-white text-xs font-semibold tracking-wider transition"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </div>
  );
};
