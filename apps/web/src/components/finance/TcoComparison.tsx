"use client";

import { useEffect, useMemo, useState } from "react";
import { Car, Fuel, TrendingDown, Zap } from "lucide-react";
import { formatVND } from "@/lib/formatters";
import { computeTco, type TcoInputs } from "@/lib/finance-analysis";
import { DEFAULTS, annualDistance, costLink, readCost } from "@/lib/cost-preview";
import { track } from "@/lib/growth-events";

function parseVndText(value: string): bigint | null {
  const normalized = value.trim();
  if (!/^\d+$/.test(normalized)) return null;
  try {
    return BigInt(normalized);
  } catch {
    return null;
  }
}

export function TcoComparison({
  model = "",
  trimId = "",
  quick = false,
  enhanced = false,
  query = "",
  evPriceVnd,
  financingInterestVnd,
  gasFinancingInterestVnd = 0n,
  className = "",
}: {
  model?: string;
  trimId?: string;
  quick?: boolean;
  enhanced?: boolean;
  query?: string;
  evPriceVnd: bigint;
  /** Interest from the EV simulation shown above this component. */
  financingInterestVnd?: bigint;
  /** Optional matching gasoline-loan interest; defaults to a disclosed cash assumption. */
  gasFinancingInterestVnd?: bigint;
  className?: string;
}) {
  const initial = readCost(enhanced ? query : "");
  const [annualKm, setAnnualKm] = useState(initial.annualKm);
  const [years, setYears] = useState(initial.years);
  const [gasPriceVnd, setGasPriceVnd] = useState(BigInt(initial.gasPrice));
  const [electricityPrice, setElectricityPrice] = useState(initial.electricity);
  const [gasolinePrice, setGasolinePrice] = useState(initial.petrol);
  const [evConsumption, setEvConsumption] = useState(initial.ev);
  const [gasConsumption, setGasConsumption] = useState(initial.gas);
  const [daily, setDaily] = useState(false);
  const [message, setMessage] = useState("");
  const [gasInterestText, setGasInterestText] = useState(gasFinancingInterestVnd.toString());

  useEffect(() => {
    setGasInterestText(gasFinancingInterestVnd.toString());
  }, [gasFinancingInterestVnd]);

  const parsedGasInterest = gasInterestText.trim() === "" ? 0n : parseVndText(gasInterestText);
  const gasInterestError = parsedGasInterest === null ? "Nhập lãi vay xe xăng bằng số nguyên VNĐ không âm." : "";
  const effectiveGasInterest = parsedGasInterest ?? 0n;

  const inputs: TcoInputs = useMemo(
    () => ({
      ...DEFAULTS,
      evKwhPer100Km: evConsumption,
      gasLitersPer100Km: gasConsumption,
      evPriceVnd,
      gasPriceVnd,
      annualKm,
      years,
      electricityVndPerKwh: electricityPrice,
      gasolineVndPerLiter: gasolinePrice,
      evFinancingInterestVnd: financingInterestVnd ?? 0n,
      gasFinancingInterestVnd: effectiveGasInterest,
    }),
    [
      evConsumption,
      gasConsumption,
      evPriceVnd,
      gasPriceVnd,
      annualKm,
      years,
      electricityPrice,
      gasolinePrice,
      financingInterestVnd,
      effectiveGasInterest,
    ],
  );

  const result = useMemo(
    () => (parsedGasInterest === null ? null : computeTco(inputs)),
    [inputs, parsedGasInterest],
  );
  const savingsPositive = result !== null && result.savingsVnd > 0n;
  const savingsEqual = result?.savingsVnd === 0n;
  const url = costLink(model, trimId, {
    annualKm,
    years,
    ev: evConsumption,
    gas: gasConsumption,
    electricity: electricityPrice,
    petrol: gasolinePrice,
    gasPrice: Number(gasPriceVnd),
  });
  const metrics = { model, trimId, result: quick ? "energy" : "full" };
  const yearChoices = enhanced ? [1, 3, 5, 7, 10] : [3, 5, 7, 10];
  if (!yearChoices.includes(years)) yearChoices.push(years);

  function reset() {
    setAnnualKm(DEFAULTS.annualKm);
    setYears(DEFAULTS.years);
    setEvConsumption(DEFAULTS.evKwhPer100Km);
    setGasConsumption(DEFAULTS.gasLitersPer100Km);
    setElectricityPrice(DEFAULTS.electricityVndPerKwh);
    setGasolinePrice(DEFAULTS.gasolineVndPerLiter);
    setGasPriceVnd(620_000_000n);
    setGasInterestText("0");
    setDaily(false);
    setMessage("");
  }

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm ${className}`}>
      <div className="flex items-center gap-3 mb-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50">
          <TrendingDown className="h-5 w-5 text-emerald-700" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-slate-950">
            {quick ? "So chi phí năng lượng — Xe điện vs Xe xăng" : "Tổng chi phí sở hữu (TCO) — Xe điện vs Xe xăng"}
          </h3>
          <p className="text-xs text-slate-500">
            {quick ? "Chỉ so tiền điện và tiền xăng trong kịch bản dưới đây" : `So sánh chi phí thực tế sau ${years} năm sử dụng`}
          </p>
        </div>
      </div>

      {enhanced && (
        <div className="mb-5 text-sm text-slate-800">
          <p>
            Giả định tham khảo cho xe mua pin. Không áp dụng cho thuê pin.{" "}
            {quick
              ? "Chỉ so tiền điện và xăng, chưa gồm giá mua xe xăng."
              : "Liên kết chia sẻ dùng giá xe mới nhất và không chứa thông tin vay. Hãy nhập lại lãi vay khi mở."}
          </p>
          <div className="my-4 grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="tco-ev-consumption" className="block text-xs font-semibold text-slate-600 mb-1">
                Điện tiêu thụ (kWh/100 km)
              </label>
              <input
                id="tco-ev-consumption"
                type="number"
                min="0.01"
                max="200"
                step="0.01"
                value={evConsumption}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (value > 0 && value <= 200 && /^\d+(?:\.\d{1,2})?$/.test(event.target.value)) {
                    setEvConsumption(value);
                  }
                }}
                className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              />
            </div>
            <div>
              <label htmlFor="tco-gas-consumption" className="block text-xs font-semibold text-slate-600 mb-1">
                Xăng tiêu thụ (lít/100 km)
              </label>
              <input
                id="tco-gas-consumption"
                type="number"
                min="0.01"
                max="200"
                step="0.01"
                value={gasConsumption}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (value > 0 && value <= 200 && /^\d+(?:\.\d{1,2})?$/.test(event.target.value)) {
                    setGasConsumption(value);
                  }
                }}
                className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
              />
            </div>
            <div>
              <label htmlFor="tco-distance-unit" className="block text-xs font-semibold text-slate-600 mb-1">
                Quãng đường mỗi năm (chọn đơn vị)
              </label>
              <div className="flex gap-2">
                <select
                  id="tco-distance-unit"
                  value={daily ? "day" : "year"}
                  onChange={(event) => setDaily(event.target.value === "day")}
                  className="rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                >
                  <option value="year">km/năm</option>
                  <option value="day">km/ngày × 365</option>
                </select>
                <input
                  aria-label={daily ? "Km mỗi ngày" : "Km mỗi năm"}
                  type="number"
                  min="1"
                  max={daily ? 1000 : 365000}
                  step="1"
                  value={daily ? Number((annualKm / 365).toFixed(2)) : annualKm}
                  onChange={(event) => {
                    try {
                      setAnnualKm(annualDistance(Number(event.target.value), daily));
                    } catch {
                      // Ignore partial/invalid input until it becomes a whole kilometre.
                    }
                  }}
                  className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1"
                />
              </div>
            </div>
          </div>
          {result && (
            <p className="rounded-xl bg-slate-100 p-4">
              Điện {formatVND(result.ev.energyVnd)} · Xăng {formatVND(result.gas.energyVnd)} · Chênh lệch (xăng trừ điện){" "}
              <strong>{formatVND(result.gas.energyVnd - result.ev.energyVnd)}</strong>
              {result.gas.energyVnd <= result.ev.energyVnd ? " — xe điện không đắt hơn về năng lượng." : ""}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-4 font-semibold text-blue-800">
            <button type="button" onClick={reset}>
              Khôi phục
            </button>
            {quick ? (
              <a href={url} onClick={() => track("tco_calculated", metrics)}>
                So tổng chi phí
              </a>
            ) : (
              <button
                type="button"
                disabled={!result}
                onClick={() => {
                  track("tco_calculated", metrics);
                  setMessage("Đã tính theo giả định hiện tại");
                }}
              >
                Xác nhận tính
              </button>
            )}
            {model && (
              <>
                <a href={"/test-drive?model=" + encodeURIComponent(model)}>Lái thử</a>
                <a href={"/configurator?model=" + encodeURIComponent(model) + "&trimId=" + encodeURIComponent(trimId)}>
                  Cấu hình
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(location.origin + url);
                      track("tco_share", metrics);
                      setMessage("Đã sao chép liên kết");
                    } catch {
                      setMessage("Không thể sao chép liên kết");
                    }
                  }}
                >
                  Sao chép liên kết
                </button>
              </>
            )}
          </div>
          <p role="status">{message}</p>
        </div>
      )}

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 mb-6">
        <div hidden={enhanced}>
          <label htmlFor="tco-annual-km" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Km mỗi năm
          </label>
          <input
            id="tco-annual-km"
            type="range"
            min={10_000}
            max={40_000}
            step={5_000}
            value={annualKm}
            onChange={(event) => setAnnualKm(Number(event.target.value))}
            className="w-full accent-emerald-600"
          />
          <span className="text-xs font-semibold text-slate-700">{annualKm.toLocaleString("vi-VN")} km/năm</span>
        </div>
        <div>
          <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Thời gian sở hữu
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Thời gian sở hữu">
            {yearChoices.map((year) => (
              <button
                key={year}
                type="button"
                aria-pressed={years === year}
                onClick={() => setYears(year)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition ${
                  years === year
                    ? "bg-emerald-700 text-white border-emerald-700"
                    : "bg-white text-slate-600 border-slate-200 hover:border-emerald-400"
                }`}
              >
                {year} năm
              </button>
            ))}
          </div>
        </div>
        <div hidden={quick}>
          <label htmlFor="tco-gas-price" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Giá xe xăng tương đương
          </label>
          <input
            id="tco-gas-price"
            type="number"
            min={1}
            max={100_000_000_000}
            step={10_000_000}
            value={Number(gasPriceVnd)}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isSafeInteger(value) && value > 0 && value <= 100_000_000_000) {
                setGasPriceVnd(BigInt(value));
              }
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-emerald-500"
          />
        </div>
        <div>
          <label htmlFor="tco-electricity-price" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Giá điện (₫/kWh)
          </label>
          <input
            id="tco-electricity-price"
            type="number"
            min={1}
            max={1_000_000}
            step={500}
            value={electricityPrice}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isSafeInteger(value) && value > 0 && value <= 1_000_000) setElectricityPrice(value);
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-emerald-500"
          />
        </div>
        <div>
          <label htmlFor="tco-gasoline-price" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Giá xăng (₫/lít)
          </label>
          <input
            id="tco-gasoline-price"
            type="number"
            min={1}
            max={1_000_000}
            step={1_000}
            value={gasolinePrice}
            onChange={(event) => {
              const value = Number(event.target.value);
              if (Number.isSafeInteger(value) && value > 0 && value <= 1_000_000) setGasolinePrice(value);
            }}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-emerald-500"
          />
        </div>
        <div hidden={quick}>
          <label htmlFor="tco-gas-interest" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Lãi vay xe xăng (₫)
          </label>
          <input
            id="tco-gas-interest"
            type="text"
            inputMode="numeric"
            value={gasInterestText}
            aria-invalid={Boolean(gasInterestError)}
            aria-describedby={gasInterestError ? "tco-gas-interest-error" : undefined}
            onChange={(event) => setGasInterestText(event.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-1 focus:border-emerald-500"
          />
          {gasInterestError && (
            <p id="tco-gas-interest-error" role="alert" className="mt-1 text-[11px] text-red-600">
              {gasInterestError}
            </p>
          )}
        </div>
      </div>

      <div hidden={quick}>
        <p className="mb-4 text-[11px] leading-relaxed text-slate-500">
          Lãi vay xe điện lấy từ mô phỏng phía trên. Lãi vay xe xăng là một giả định riêng (mặc định 0 ₫); hãy nhập khoản
          tương ứng để so sánh hai phương án cùng kịch bản vay.
        </p>

        {result ? (
          <>
            {/* Comparison table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 text-slate-500 font-semibold">Hạng mục</th>
                    <th className="py-3 px-4 text-emerald-700 font-bold">
                      <span className="flex items-center gap-1.5">
                        <Zap className="h-3.5 w-3.5" /> Xe điện
                      </span>
                    </th>
                    <th className="py-3 px-4 text-orange-700 font-bold">
                      <span className="flex items-center gap-1.5">
                        <Fuel className="h-3.5 w-3.5" /> Xe xăng
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-2.5 px-4 text-slate-600">Giá mua xe</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-800">{formatVND(result.ev.priceVnd)}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-800">{formatVND(result.gas.priceVnd)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-600">Lãi vay (theo từng phương án)</td>
                    <td className="py-2.5 px-4 text-slate-700">{formatVND(result.ev.financingVnd)}</td>
                    <td className="py-2.5 px-4 text-slate-700">{formatVND(result.gas.financingVnd)}</td>
                  </tr>
                  <tr className="bg-emerald-50/40">
                    <td className="py-2.5 px-4 text-slate-600 font-medium">
                      Nhiên liệu / Điện ({result.totalKm.toLocaleString("vi-VN")} km)
                    </td>
                    <td className="py-2.5 px-4 font-bold text-emerald-700">{formatVND(result.ev.energyVnd)}</td>
                    <td className="py-2.5 px-4 font-bold text-orange-700">{formatVND(result.gas.energyVnd)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-600">Bảo dưỡng định kỳ</td>
                    <td className="py-2.5 px-4 text-slate-700">{formatVND(result.ev.maintenanceVnd)}</td>
                    <td className="py-2.5 px-4 text-slate-700">{formatVND(result.gas.maintenanceVnd)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-600">Bảo hiểm thân vỏ</td>
                    <td className="py-2.5 px-4 text-slate-700">{formatVND(result.ev.insuranceVnd)}</td>
                    <td className="py-2.5 px-4 text-slate-700">{formatVND(result.gas.insuranceVnd)}</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-slate-600">Giá trị bán lại (sau {years} năm)</td>
                    <td className="py-2.5 px-4 text-emerald-700">−{formatVND(result.ev.resaleVnd)}</td>
                    <td className="py-2.5 px-4 text-orange-700">−{formatVND(result.gas.resaleVnd)}</td>
                  </tr>
                  <tr className="bg-slate-950 text-white">
                    <td className="py-3 px-4 font-bold">TỔNG CHI PHÍ SỞ HỮU</td>
                    <td className="py-3 px-4 font-extrabold text-emerald-400">{formatVND(result.ev.tcoVnd)}</td>
                    <td className="py-3 px-4 font-extrabold text-orange-300">{formatVND(result.gas.tcoVnd)}</td>
                  </tr>
                  <tr className="bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-600">Chi phí mỗi km</td>
                    <td className="py-2.5 px-4 font-bold text-emerald-700">{formatVND(result.ev.costPerKmVnd)}/km</td>
                    <td className="py-2.5 px-4 font-bold text-orange-700">{formatVND(result.gas.costPerKmVnd)}/km</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Savings highlight */}
            <div
              className={`mt-4 p-4 rounded-xl flex items-center gap-4 ${
                savingsPositive || savingsEqual ? "bg-emerald-50 border border-emerald-200" : "bg-orange-50 border border-orange-200"
              }`}
            >
              <Car className={`h-8 w-8 shrink-0 ${savingsPositive || savingsEqual ? "text-emerald-700" : "text-orange-700"}`} />
              <div>
                <p className={`text-sm font-bold ${savingsPositive || savingsEqual ? "text-emerald-800" : "text-orange-800"}`}>
                  {savingsEqual
                    ? `Hai phương án có cùng tổng chi phí sau ${years} năm trong kịch bản này.`
                    : savingsPositive
                      ? `Tiết kiệm ${formatVND(result.savingsVnd)} sau ${years} năm khi chọn xe điện`
                      : `Xe xăng rẻ hơn ${formatVND(-result.savingsVnd)} trong kịch bản này`}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Giả định: điện {electricityPrice.toLocaleString("vi-VN")} ₫/kWh, xăng {gasolinePrice.toLocaleString("vi-VN")}{" "}
                  ₫/lít, xe điện tiêu thụ {evConsumption} kWh/100km, xe xăng {gasConsumption} lít/100km. Chi phí được làm tròn nửa
                  lên tới đồng.
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
            {gasInterestError || "Không thể tính TCO với giả định hiện tại."}
          </div>
        )}
      </div>
    </div>
  );
}
