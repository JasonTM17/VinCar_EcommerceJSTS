import Link from "next/link";
import { ArrowRight, CarFront, Package } from "lucide-react";
import { apiFetch, type AccessoryModelGroup } from "@/lib/api";
import {
  accessoryConfiguratorHref,
  chooseAccessoryModelFilter,
  countAccessories,
  filterAccessoryGroups,
  normalizeAccessoryCatalog,
} from "@/lib/accessories";
import { getDisplayVehicleName } from "@/lib/car-assets";
import { formatVND } from "@/lib/formatters";

export const dynamic = "force-dynamic";

function firstParam(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

export default async function AccessoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ model?: string | string[] }>;
}) {
  const sp = await searchParams;
  let groups: AccessoryModelGroup[] = [];
  let loadError = false;

  try {
    const payload = await apiFetch<unknown>("/accessories", { timeoutMs: 10000 });
    groups = normalizeAccessoryCatalog(payload);
  } catch {
    loadError = true;
  }

  const selectedModel = chooseAccessoryModelFilter(groups, firstParam(sp.model));
  const visibleGroups = filterAccessoryGroups(groups, selectedModel);
  const visibleCount = countAccessories(visibleGroups);
  const retryHref = `/accessories${selectedModel ? `?model=${encodeURIComponent(selectedModel)}` : ""}`;

  return (
    <main className="min-h-screen bg-[#FAFAFA]">
      <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:px-16 lg:py-14">
        <header className="border-b border-black/[0.06] pb-8">
          <p className="mb-3 text-[11px] font-bold tracking-[0.18em] text-[#0066CC]">
            Phụ kiện chính hãng
          </p>
          <h1 className="max-w-4xl font-display text-4xl font-medium leading-[1.08] tracking-[-0.02em] text-slate-950 sm:text-5xl">
            Phụ kiện và tùy chọn chính hãng cho xe Lạc Việt EV
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-[15px]">
            Phụ kiện và tùy chọn được chọn cùng cấu hình xe; đại lý xác nhận lắp đặt hoặc bàn giao.
          </p>

          {!loadError && groups.length > 0 && (
            <nav aria-label="Lọc phụ kiện theo dòng xe" className="mt-7 flex flex-wrap gap-2">
              <Link
                href="/accessories"
                aria-current={selectedModel === null ? "page" : undefined}
                className={filterChipClass(selectedModel === null)}
              >
                Tất cả
              </Link>
              {groups.map((group) => (
                <Link
                  key={group.model.slug}
                  href={`/accessories?model=${encodeURIComponent(group.model.slug)}`}
                  aria-current={selectedModel === group.model.slug ? "page" : undefined}
                  className={filterChipClass(selectedModel === group.model.slug)}
                >
                  {getDisplayVehicleName(group.model.slug, group.model.name)}
                </Link>
              ))}
            </nav>
          )}
        </header>

        {loadError ? (
          <div role="alert" className="mt-8 rounded-3xl border border-red-200 bg-white py-20 text-center">
            <CarFront aria-hidden="true" className="mx-auto h-10 w-10 text-red-300" />
            <p className="mt-3 text-sm font-semibold text-slate-700">Không tải được danh mục phụ kiện, vui lòng thử lại.</p>
            <Link
              href={retryHref}
              className="mt-5 inline-flex min-h-11 items-center rounded-full bg-slate-950 px-6 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              Thử lại
            </Link>
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="mt-8 rounded-3xl border border-slate-200 bg-white py-20 text-center">
            <Package aria-hidden="true" className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-700">Chưa có phụ kiện nào đang niêm yết.</p>
            <Link
              href="/vehicles"
              className="mt-5 inline-flex min-h-11 items-center rounded-full border border-slate-300 px-6 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#0066CC] hover:text-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
            >
              Xem các dòng xe
            </Link>
          </div>
        ) : (
          <>
            <p className="mt-6 text-xs font-semibold tracking-[0.08em] text-slate-500">
              {visibleCount} tùy chọn • {visibleGroups.length} dòng xe
            </p>
            {visibleGroups.map((group) => {
              const modelName = getDisplayVehicleName(group.model.slug, group.model.name);
              return (
                <section key={group.model.slug} aria-labelledby={`accessories-${group.model.slug}`} className="mt-10">
                  <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-4">
                    <div>
                      <p className="text-[11px] font-bold tracking-[0.14em] text-slate-500">Dòng xe tương thích</p>
                      <h2 id={`accessories-${group.model.slug}`} className="mt-1 font-display text-3xl font-medium tracking-tight text-slate-950">
                        {modelName}
                      </h2>
                    </div>
                    <Link
                      href={`/vehicles/${group.model.slug}`}
                      className="inline-flex min-h-11 items-center rounded-full px-2 text-sm font-semibold text-[#0066CC] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                    >
                      Xem xe
                    </Link>
                  </div>

                  {group.trims.map((trim) => (
                    <div key={trim.id} className="mt-7">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-950">Phiên bản {trim.name}</h3>
                        <span className="text-xs font-medium text-slate-500">{trim.accessories.length} tùy chọn</span>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {trim.accessories.map((accessory) => (
                          <article
                            key={accessory.id}
                            className="flex h-full flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-[0_18px_42px_-30px_rgba(15,23,42,0.2)]"
                          >
                            <div className="flex h-36 items-center justify-center border-b border-slate-100 bg-gradient-to-br from-slate-50 via-white to-blue-50">
                              {accessory.imageUrl ? (
                                <img
                                  src={accessory.imageUrl}
                                  alt={accessory.name}
                                  width={320}
                                  height={144}
                                  loading="lazy"
                                  decoding="async"
                                  className="h-full w-full object-contain p-4"
                                />
                              ) : (
                                <span aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-full border border-blue-100 bg-white text-[#0066CC] shadow-sm">
                                  <Package className="h-7 w-7" />
                                </span>
                              )}
                            </div>
                            <div className="flex flex-1 flex-col p-5">
                              <h4 className="text-base font-bold leading-snug text-slate-950">{accessory.name}</h4>
                              {accessory.description ? (
                                <p className="mt-2 text-sm leading-relaxed text-slate-600">{accessory.description}</p>
                              ) : null}
                              <div className="mt-auto pt-5">
                                <div className="flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
                                  <div>
                                    <span className="block text-[11px] font-bold tracking-[0.12em] text-slate-500">Giá tùy chọn</span>
                                    <p className="mt-1 text-lg font-extrabold tabular-nums text-[#0066CC]">{formatVND(accessory.priceVnd)}</p>
                                  </div>
                                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{trim.name}</span>
                                </div>
                                <Link
                                  href={accessoryConfiguratorHref(group.model.slug, trim.id, accessory.id)}
                                  aria-label={`Chọn ${accessory.name} trong cấu hình ${modelName} phiên bản ${trim.name}`}
                                  className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0066CC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2"
                                >
                                  Chọn trong cấu hình
                                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                                </Link>
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>
              );
            })}

            <div className="mt-12 rounded-3xl border border-blue-100 bg-blue-50/70 p-5 text-sm leading-relaxed text-slate-700">
              Phụ kiện được thanh toán trong báo giá xe; đại lý xác nhận lắp đặt hoặc bàn giao. Hiện chưa bán riêng trực tuyến.
            </div>
          </>
        )}
      </div>
    </main>
  );
}

function filterChipClass(active: boolean): string {
  const base = "inline-flex min-h-11 items-center rounded-full px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066CC] focus-visible:ring-offset-2";
  return active
    ? `${base} bg-slate-950 text-white`
    : `${base} border border-slate-300 bg-white text-slate-600 transition-colors hover:border-[#0066CC] hover:text-[#0066CC]`;
}
