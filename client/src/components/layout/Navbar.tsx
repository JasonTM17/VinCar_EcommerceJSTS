import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, ChevronRight, MapPin, Search, User as UserIcon, X } from 'lucide-react';
import { formatVnd, vehiclesApi } from '../../services/apiClient';
import { User, VehicleModel } from '../../types/api';

interface NavbarProps {
  onOpenTestDrive: (modelId?: string, showroomId?: string) => void;
  user: User | null;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenTestDrive, user }) => {
  const [scrolled, setScrolled] = useState(false);
  const [megaMenuOpen, setMegaMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [vehicles, setVehicles] = useState<VehicleModel[]>([]);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isDarkCampaign = pathname.startsWith('/vehicles/');

  useEffect(() => {
    vehiclesApi.getAll().then(setVehicles);
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const filteredVehicles = vehicles.filter((v) =>
    v.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 border-b ${
          isDarkCampaign
            ? 'bg-[#0B0B0C]/90 backdrop-blur-xl border-[#C9C5BD]/15 text-[#F5F3EE]'
            : scrolled || megaMenuOpen
            ? 'bg-white/95 backdrop-blur-xl border-slate-200 shadow-sm text-slate-800'
            : 'bg-white/90 backdrop-blur-md border-slate-100 text-slate-800'
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-6 lg:px-12 h-16 flex items-center justify-between">
          {/* LEFT: Main Navigation */}
          <nav
            className={`hidden md:flex items-center space-x-7 text-[13px] font-medium ${
              isDarkCampaign ? 'text-[#F5F3EE]/75' : 'text-slate-600'
            }`}
          >
            <button
              type="button"
              onClick={() => setMegaMenuOpen((prev) => !prev)}
              className={`transition py-5 border-b-2 cursor-pointer ${
                isDarkCampaign
                  ? megaMenuOpen
                    ? 'border-[#C9C5BD] text-[#F5F3EE]'
                    : 'border-transparent hover:text-[#F5F3EE]'
                  : megaMenuOpen
                  ? 'border-[#0066CC] text-slate-950'
                  : 'border-transparent hover:text-slate-950'
              }`}
            >
              Các dòng xe
            </button>
            <a
              href="/#lineup"
              onClick={() => setMegaMenuOpen(false)}
              className={`transition py-5 ${isDarkCampaign ? 'hover:text-[#F5F3EE]' : 'hover:text-slate-950'}`}
            >
              Chọn xe & Giá
            </a>
            <a
              href="/#nearest-store"
              onClick={() => setMegaMenuOpen(false)}
              className={`transition py-5 ${isDarkCampaign ? 'hover:text-[#F5F3EE]' : 'hover:text-slate-950'}`}
            >
              Cửa hàng gần nhất
            </a>
            <a
              href="/#calculator"
              onClick={() => setMegaMenuOpen(false)}
              className={`transition py-5 ${isDarkCampaign ? 'hover:text-[#F5F3EE]' : 'hover:text-slate-950'}`}
            >
              Trả góp
            </a>
          </nav>

          {/* CENTER: LẠC VIỆT EV Brand Emblem */}
          <Link
            to="/"
            onClick={() => setMegaMenuOpen(false)}
            className="flex items-center space-x-2.5 group"
            aria-label="Lạc Việt EV Home"
          >
            <div className="w-9 h-9 rounded-full border border-slate-200/30 overflow-hidden bg-black flex items-center justify-center">
              <img
                src="/assets/cars/lacviet-logo.jpg"
                alt="Lạc Việt EV"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex flex-col leading-none">
              <span
                className={`text-sm font-bold tracking-[0.18em] ${
                  isDarkCampaign ? 'text-[#F5F3EE]' : 'text-slate-950'
                }`}
              >
                LẠC VIỆT
              </span>
              <span
                className={`text-[9px] font-semibold tracking-[0.26em] mt-0.5 ${
                  isDarkCampaign ? 'text-[#C9C5BD]' : 'text-[#0066CC]'
                }`}
              >
                ELECTRIC
              </span>
            </div>
          </Link>

          {/* RIGHT: Conversion & Utility Controls */}
          <div
            className={`flex items-center space-x-3 sm:space-x-4 ${
              isDarkCampaign ? 'text-[#F5F3EE]/85' : 'text-slate-700'
            }`}
          >
            <Link
              to="/locations"
              className={`hidden sm:flex items-center space-x-1.5 text-xs font-medium px-3 py-1.5 transition ${
                isDarkCampaign ? 'hover:text-[#F5F3EE]' : 'rounded-full hover:bg-slate-100'
              }`}
            >
              <MapPin className={`w-3.5 h-3.5 ${isDarkCampaign ? 'text-[#C9C5BD]' : 'text-[#0066CC]'}`} />
              <span>Showroom & Trạm sạc</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                setMegaMenuOpen(false);
              }}
              className={`p-2 transition cursor-pointer ${
                isDarkCampaign ? 'hover:text-[#F5F3EE]' : 'rounded-full hover:bg-slate-100 text-slate-700'
              }`}
              aria-label="Tìm kiếm xe"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onOpenTestDrive()}
              className={`inline-flex items-center space-x-1.5 text-xs font-semibold px-4 py-2 transition cursor-pointer ${
                isDarkCampaign
                  ? 'rounded-[2px] bg-[#C9C5BD] text-[#0B0B0C] hover:bg-[#F5F3EE]'
                  : 'rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Đặt lái thử</span>
            </button>

            <Link
              to={user ? '/my-orders' : '/auth'}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                isDarkCampaign
                  ? 'bg-white/10 hover:bg-white/20 text-[#F5F3EE]'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
              }`}
              title={user ? user.fullName : 'Đăng nhập / Tài khoản'}
            >
              <UserIcon className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* MEGA MENU DROPDOWN (PURE WHITE) */}
        <AnimatePresence>
          {megaMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="bg-white border-t border-slate-200 shadow-2xl"
            >
              <div className="max-w-[1440px] mx-auto px-6 lg:px-12 py-8">
                <div className="flex items-center justify-between mb-6">
                  <span className="text-xs uppercase tracking-[0.22em] text-slate-500 font-semibold">
                    Khám phá các dòng xe thuần điện LẠC VIỆT EV
                  </span>
                  <button
                    type="button"
                    onClick={() => setMegaMenuOpen(false)}
                    className="text-slate-500 hover:text-slate-900 flex items-center space-x-1 text-xs font-medium cursor-pointer"
                  >
                    <span>Đóng</span>
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 max-h-[70vh] overflow-y-auto pr-1">
                  {vehicles.map((car) => (
                    <button
                      key={car.id}
                      type="button"
                      onClick={() => {
                        setMegaMenuOpen(false);
                        navigate(`/vehicles/${car.slug}`);
                      }}
                      className="group text-left bg-white hover:bg-slate-50 border border-slate-200 hover:border-[#0066CC] rounded-2xl p-4 transition cursor-pointer"
                    >
                      <div className="aspect-[16/9] rounded-xl overflow-hidden bg-white mb-3 flex items-center justify-center">
                        <img
                          src={car.thumbnailUrl}
                          alt={car.name}
                          className="w-full h-full object-contain group-hover:scale-105 transition duration-500"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-sm text-slate-900">{car.name}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {car.passengerCapacity} chỗ • {car.payloadKg} kg
                          </div>
                          <div className="text-xs font-semibold text-[#0066CC] mt-1">
                            Từ {formatVnd(car.basePrice)}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0066CC] group-hover:translate-x-1 transition" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* SPOTLIGHT SEARCH OVERLAY (LIGHT THEME) */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-md flex items-start justify-center pt-24 px-4"
          >
            <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl">
              <div className="flex items-center border-b border-slate-200 pb-4">
                <Search className="w-5 h-5 text-slate-400 mr-3" />
                <input
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm mẫu xe (LV-Sport GT, LV-Urban C5, LV-Mini M4, LV-5 SUV, LV-7 MPV)..."
                  className="w-full bg-transparent text-slate-900 placeholder-slate-400 focus:outline-none text-base"
                />
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4 max-h-80 overflow-y-auto divide-y divide-slate-100">
                {filteredVehicles.map((car) => (
                  <button
                    key={car.id}
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      navigate(`/vehicles/${car.slug}`);
                    }}
                    className="w-full flex items-center justify-between py-3 px-2 hover:bg-slate-50 rounded-xl transition text-left cursor-pointer"
                  >
                    <div className="flex items-center space-x-4">
                      <img
                        src={car.thumbnailUrl}
                        alt={car.name}
                        className="w-20 h-11 object-contain rounded bg-white border border-slate-100"
                      />
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{car.name}</div>
                        <div className="text-xs text-slate-500">
                          {car.passengerCapacity} chỗ • Thực tải {car.payloadKg} kg
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-[#0066CC]">{formatVnd(car.basePrice)}</span>
                  </button>
                ))}
                {filteredVehicles.length === 0 && (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Không tìm thấy mẫu xe phù hợp với "{searchQuery}"
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
