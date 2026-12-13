import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../services/apiClient';
import { User } from '../types/api';

interface AuthPageProps {
  onAuthSuccess: (user: User) => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onAuthSuccess }) => {
  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === 'LOGIN'
          ? await authApi.login({ email, password })
          : await authApi.register({ email, password, fullName, phoneNumber });
      onAuthSuccess(res.user);
      navigate('/my-orders');
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          'Không thể kết nối máy chủ hoặc thông tin đăng nhập chưa chính xác.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white pt-28 pb-20 px-6 flex items-center justify-center">
      <div className="max-w-md w-full bg-[#0E1117] border border-white/15 rounded-3xl p-8 sm:p-10 shadow-2xl">
        <div className="text-center mb-8">
          <span className="text-[11px] uppercase tracking-[0.25em] text-blue-400 font-semibold">
            LẠC VIỆT EV Member Portal
          </span>
          <h1 className="font-serif text-4xl mt-2">
            {mode === 'LOGIN' ? 'Đăng nhập tài khoản' : 'Tạo tài khoản mới'}
          </h1>
        </div>

        <div className="grid grid-cols-2 bg-[#161B24] p-1 rounded-full border border-white/10 mb-6 text-xs">
          <button
            onClick={() => setMode('LOGIN')}
            className={`py-2 rounded-full font-semibold transition ${
              mode === 'LOGIN' ? 'bg-white text-black' : 'text-slate-400'
            }`}
          >
            Đăng nhập
          </button>
          <button
            onClick={() => setMode('REGISTER')}
            className={`py-2 rounded-full font-semibold transition ${
              mode === 'REGISTER' ? 'bg-white text-black' : 'text-slate-400'
            }`}
          >
            Đăng ký
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {mode === 'REGISTER' && (
            <>
              <div>
                <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                  Họ và tên *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
                  Số điện thoại
                </label>
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="0901234567"
                  className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
              Email *
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="khachhang@gmail.com"
              className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-slate-400 uppercase tracking-wider mb-1.5">
              Mật khẩu *
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full bg-[#161B24] border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0077EE] disabled:opacity-50 text-white font-semibold tracking-wider uppercase transition mt-2"
          >
            {loading ? 'Đang xử lý...' : mode === 'LOGIN' ? 'Đăng nhập' : 'Đăng ký ngay'}
          </button>
        </form>

        {mode === 'LOGIN' && (
          <div className="mt-6 pt-5 border-t border-white/10 text-[11px] text-slate-400 space-y-1.5">
            <div className="font-semibold text-slate-300">Tài khoản thử nghiệm (Backend Seed):</div>
            <div>Khách hàng: <code className="text-blue-400">khachhang@gmail.com</code> / <code className="text-blue-400">VinFast@2026</code></div>
            <div>Quản trị viên: <code className="text-blue-400">admin@vinfast.example</code> / <code className="text-blue-400">VinFast@2026</code></div>
          </div>
        )}
      </div>
    </div>
  );
};
