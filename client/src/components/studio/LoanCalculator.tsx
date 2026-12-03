import React, { useEffect, useState } from 'react';
import { FALLBACK_VEHICLES } from '../../data/fallbackData';
import { formatVnd } from '../../services/apiClient';

interface LoanCalculatorProps {
  carPrice?: number;
  onBookDeposit?: () => void;
}

const CITY_FEES = [
  { id: 'HCM', name: 'TP. Hồ Chí Minh', plateFee: 20000000 },
  { id: 'HN', name: 'Hà Nội', plateFee: 20000000 },
  { id: 'OTHER', name: 'Các tỉnh thành khác', plateFee: 1000000 },
];

export const LoanCalculator: React.FC<LoanCalculatorProps> = ({
  carPrice,
  onBookDeposit,
}) => {
  const [selectedSlug, setSelectedSlug] = useState('lv-sport-gt');
  const [cityId, setCityId] = useState('HCM');
  const [prepaidPercent, setPrepaidPercent] = useState(30);
  const [years, setYears] = useState(5);

  const selectedModel =
    FALLBACK_VEHICLES.find((v) => v.slug === selectedSlug) || FALLBACK_VEHICLES[3];
  const effectivePrice = carPrice ?? Number(selectedModel.basePrice);

  useEffect(() => {
    if (carPrice !== undefined) {
      setPrepaidPercent(30);
    }
  }, [carPrice]);

  const selectedCity = CITY_FEES.find((c) => c.id === cityId) || CITY_FEES[0];
  const registrationTax = 0; // Miễn 100% lệ phí trước bạ cho xe điện
  const insuranceAndRoadFee = effectivePrice < 50000000 ? 500000 : 2200000;
  const effectivePlateFee = effectivePrice < 50000000 ? 2000000 : selectedCity.plateFee;
  const onRoadTotal = effectivePrice + effectivePlateFee + registrationTax + insuranceAndRoadFee;

  const prepaidAmount = Math.round((effectivePrice * prepaidPercent) / 100);
  const loanAmount = effectivePrice - prepaidAmount;
  const months = years * 12;
  const monthlyRate = 0.075 / 12; // 7.5%/năm
  const monthlyPayment =
    (loanAmount * monthlyRate * Math.pow(1 + monthlyRate, months)) /
    (Math.pow(1 + monthlyRate, months) - 1);

  return (
    <section id="calculator" className="bg-white text-slate-900 py-16 sm:py-20 px-4 sm:px-6 lg:px-12 border-t border-slate-200 scroll-mt-[calc(var(--header-h)+16px)]">
      <div className="max-w-[1440px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        <div className="lg:col-span-5">
          <span className="text-xs uppercase tracking-[0.25em] text-[#0066CC] font-semibold">
            Tài chính minh bạch
          </span>
          <h2 className="font-serif text-4xl lg:text-5xl text-black mt-2 leading-tight">
            Dự toán lăn bánh & Trả góp
          </h2>
          <p className="text-sm text-slate-600 font-light leading-relaxed mt-4">
            Tính toán tức thì tổng chi phí lăn bánh theo khu vực đăng ký biển số và phương án trả góp ưu đãi từ các ngân hàng đối tác.
          </p>

          <div className="mt-8 bg-[#F7F7F7] rounded-2xl p-6 border border-slate-200 space-y-3 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Giá xe niêm yết (VAT):</span>
              <span className="font-semibold text-black">{formatVnd(effectivePrice)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Lệ phí trước bạ (Xe điện):</span>
              <span className="font-semibold text-emerald-600">0 VNĐ (Miễn 100%)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Phí cấp biển số ({selectedCity.name}):</span>
              <span className="font-semibold text-black">{formatVnd(effectivePlateFee)}</span>
            </div>
            <div className="flex justify-between pt-3 border-t border-slate-200 text-sm">
              <span className="font-semibold text-black">Tổng giá lăn bánh dự kiến:</span>
              <span className="font-bold text-[#0066CC]">{formatVnd(onRoadTotal)}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#FAFAFA] text-slate-900 rounded-3xl p-5 sm:p-8 lg:p-10 shadow-sm border border-slate-200 space-y-6 sm:space-y-7">
          {carPrice === undefined && (
            <div>
              <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2.5">
                Chọn dòng xe điện dự toán
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {FALLBACK_VEHICLES.map((v) => (
                  <button
                    key={v.slug}
                    type="button"
                    onClick={() => setSelectedSlug(v.slug)}
                    className={`py-2 px-3 rounded-xl text-left text-xs border transition cursor-pointer ${
                      selectedSlug === v.slug
                        ? 'bg-[#0066CC] text-white border-[#0066CC]'
                        : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div className="font-semibold truncate">{v.name.replace('Lạc Việt ', '')}</div>
                    <div className="text-[10px] opacity-80">
                      {v.passengerCapacity} chỗ • {v.payloadKg} kg
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs uppercase tracking-wider text-slate-500 font-semibold mb-2.5">
              Nơi đăng ký biển số
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {CITY_FEES.map((city) => (
                <button
                  key={city.id}
                  type="button"
                  onClick={() => setCityId(city.id)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                    cityId === city.id
                      ? 'bg-slate-950 text-white border-slate-950'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {city.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs uppercase tracking-wider mb-2">
              <span className="text-slate-600">
                Trả trước: <strong className="text-[#0066CC] text-sm">{prepaidPercent}%</strong>
              </span>
              <span className="font-mono font-semibold text-slate-900">{formatVnd(prepaidAmount)}</span>
            </div>
            <input
              type="range"
              min={20}
              max={70}
              step={5}
              value={prepaidPercent}
              onChange={(e) => setPrepaidPercent(Number(e.target.value))}
              className="w-full h-2 bg-slate-200 rounded-lg cursor-pointer accent-[#0066CC]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs uppercase tracking-wider mb-2">
              <span className="text-slate-600">
                Thời gian vay:{' '}
                <strong className="text-[#0066CC] text-sm">
                  {years} Năm ({months} tháng)
                </strong>
              </span>
              <span className="text-slate-500">Lãi suất ước tính: 7.5%/năm</span>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              step={1}
              value={years}
              onChange={(e) => setYears(Number(e.target.value))}
              className="w-full h-2 bg-slate-200 rounded-lg cursor-pointer accent-[#0066CC]"
            />
          </div>

          <div className="bg-slate-950 text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-widest text-blue-300">
                Trả góp hàng tháng (Gốc + Lãi)
              </div>
              <div className="font-serif lining-nums tabular-nums font-semibold tracking-tight text-3xl sm:text-4xl text-white mt-1">
                {formatVnd(Math.round(monthlyPayment))}{' '}
                <span className="text-sm font-sans font-normal text-slate-400">/ tháng</span>
              </div>
            </div>

            {onBookDeposit && (
              <button
                type="button"
                onClick={onBookDeposit}
                className="px-6 py-3.5 rounded-full bg-[#0066CC] hover:bg-[#0077EE] text-white text-xs font-semibold tracking-wider transition shadow-lg shadow-[#0066CC]/30 shrink-0 cursor-pointer"
              >
                Đặt cọc giữ ưu đãi
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
