#!/usr/bin/env node
/**
 * Idempotent demo-data seeding through the public/admin HTTP API.
 *
 * Why not the Prisma seed: `prisma/seed.ts` refuses a non-local database
 * (ALLOW_PRODUCTION_SEED) and resets rows, while this script only *adds*
 * missing records and never touches existing ones. It needs no database
 * credentials — only an ADMIN login on the target deployment.
 *
 * Required env (never commit real values; pass them inline or via your shell):
 *   SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD
 * Optional:
 *   SEED_API_URL       default http://localhost:4000/api/v1
 *   SEED_DRY_RUN       "true" to print the plan without writing
 *   SEED_SCALE         multiplicand for slot days / unit count (default 1)
 *
 * Run: SEED_API_URL=https://... SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD=... \
 *      node scripts/seed-production-api.mjs
 */
const API = (process.env.SEED_API_URL ?? "http://localhost:4000/api/v1").replace(/\/+$/, "");
const EMAIL = process.env.SEED_ADMIN_EMAIL;
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const DRY = process.env.SEED_DRY_RUN === "true";
const SCALE = Math.max(1, Number(process.env.SEED_SCALE ?? 1));

if (!EMAIL || !PASSWORD) {
  console.error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required (ADMIN role).");
  process.exit(2);
}

const counts = {};

async function api(path, { method = "GET", body, token } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 200);
  }
  return { status: response.status, data };
}

function record(kind) {
  counts[kind] = (counts[kind] ?? 0) + 1;
}

function skip(kind, reason) {
  counts[`${kind} (skipped)`] = (counts[`${kind} (skipped)`] ?? 0) + 1;
  console.log(`SKIP  ${kind}: ${reason}`);
}

function fail(kind, response) {
  counts[`${kind} (failed)`] = (counts[`${kind} (failed)`] ?? 0) + 1;
  console.log(`FAIL  ${kind}: ${response.status} ${JSON.stringify(response.data).slice(0, 200)}`);
}

function dayIso(offset) {
  const date = new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

const today = () => new Date().toISOString();

/* ------------------------------------------------------------------ data */

const PROMOTIONS = [
  { code: "SEED27XUAN", name: "Ưu đãi xuân 2027", description: "Giảm 3% cho khách đặt cọc trong tháng 1.", discountType: "PERCENTAGE", discountValue: 300, maxDiscountVnd: 60_000_000, minVehiclePriceVnd: 0, stacking: "EXCLUSIVE", days: 45 },
  { code: "SEED27SAC", name: "Ưu đãi hệ sinh thái sạc", description: "Giảm 2% khi mua xe kèm gói sạc tại nhà.", discountType: "PERCENTAGE", discountValue: 200, maxDiscountVnd: 40_000_000, minVehiclePriceVnd: 0, stacking: "STACKABLE", days: 60 },
  { code: "SEED27CUOI", name: "Ưu đãi cuối quý", description: "Giảm trực tiếp 15 triệu cho đơn từ 600 triệu.", discountType: "FIXED", discountValue: 15_000_000, minVehiclePriceVnd: 600_000_000, stacking: "EXCLUSIVE", days: 30 },
  { code: "SEED27TAXI", name: "Ưu đãi đội xe dịch vụ", description: "Giảm 5% cho khách mua từ 3 xe.", discountType: "PERCENTAGE", discountValue: 500, maxDiscountVnd: 120_000_000, minVehiclePriceVnd: 0, stacking: "EXCLUSIVE", days: 90 },
  { code: "SEED27PIN", name: "Ưu đãi thuê pin năm đầu", description: "Giảm 10 triệu khi chọn gói thuê pin.", discountType: "FIXED", discountValue: 10_000_000, minVehiclePriceVnd: 400_000_000, stacking: "STACKABLE", days: 120 },
  { code: "SEED27TINH", name: "Ưu đãi khách tỉnh", description: "Hỗ trợ 8 triệu chi phí vận chuyển liên tỉnh.", discountType: "FIXED", discountValue: 8_000_000, minVehiclePriceVnd: 0, stacking: "STACKABLE", days: 75 },
];

const COUPONS = [
  { code: "SEED27A", name: "Giảm 5 triệu đặt cọc", discountType: "FIXED", discountValue: "5000000", minOrderVnd: "200000000", usageLimit: 50, perUserLimit: 1, days: 30 },
  { code: "SEED27B", name: "Giảm 2% đơn hàng", discountType: "PERCENTAGE", discountValue: "200", maxDiscountVnd: "25000000", minOrderVnd: "300000000", usageLimit: 80, perUserLimit: 1, days: 45 },
  { code: "SEED27C", name: "Ưu đãi thành viên mới", discountType: "FIXED", discountValue: "3000000", minOrderVnd: "0", usageLimit: 100, perUserLimit: 1, days: 60 },
  { code: "SEED27D", name: "Giảm 1,5% cuối tuần", discountType: "PERCENTAGE", discountValue: "150", maxDiscountVnd: "20000000", minOrderVnd: "250000000", usageLimit: 60, perUserLimit: 1, days: 21 },
  { code: "SEED27E", name: "Hỗ trợ phí lăn bánh", discountType: "FIXED", discountValue: "7000000", minOrderVnd: "500000000", usageLimit: 40, perUserLimit: 1, days: 40 },
  { code: "SEED27F", name: "Ưu đãi giới thiệu bạn bè", discountType: "FIXED", discountValue: "4000000", minOrderVnd: "0", usageLimit: 200, perUserLimit: 2, days: 90 },
  { code: "SEED27G", name: "Giảm 3% xe tồn kho", discountType: "PERCENTAGE", discountValue: "300", maxDiscountVnd: "45000000", minOrderVnd: "0", usageLimit: 30, perUserLimit: 1, days: 30 },
  { code: "SEED27H", name: "Ưu đãi thu cũ đổi mới", discountType: "FIXED", discountValue: "6000000", minOrderVnd: "350000000", usageLimit: 50, perUserLimit: 1, days: 60 },
];

const BANNERS = [
  { title: "Trả góp 0% trong 12 tháng đầu", subtitle: "Duyệt hồ sơ online, nhận xe trong 7 ngày.", imageUrl: "/assets/cars/covers/cover-offer-1920w.webp", linkUrl: "/finance", placement: "HOME_STRIP", priority: 20 },
  { title: "Thu cũ đổi mới, định giá trong 24 giờ", subtitle: "Gửi ảnh xe cũ, nhận báo giá trước khi quyết định.", imageUrl: "/assets/cars/campaign/story-detail.webp", linkUrl: "/trade-in", placement: "VEHICLE_DETAIL", priority: 25 },
  { title: "Đặt cọc online, giữ xe 48 giờ", subtitle: "Hoàn cọc nếu hủy trước khi xe được phân bổ.", imageUrl: "/assets/cars/campaign/story-charging.webp", linkUrl: "/checkout", placement: "CHECKOUT", priority: 30 },
];

const CMS_PAGES = [
  {
    slug: "cam-nang-sac-pin-tai-nha",
    title: "Cẩm nang sạc pin tại nhà an toàn",
    seoDescription: "Chọn công suất, dây sạc và vị trí đặt bộ sạc tại nhà để sạc pin xe điện an toàn.",
    blocks: [
      { type: "rich-text", heading: "Chọn công suất phù hợp", text: "Sạc tại nhà nên dùng bộ sạc AC 7,4 kW đến 11 kW. Với nhu cầu đi lại dưới 60 km mỗi ngày, sạc qua đêm 6-8 giờ là đủ cho phần lớn dòng xe." },
      { type: "rich-text", heading: "An toàn đường điện", text: "Nên đi dây riêng từ tủ điện, dùng aptomat và tiếp địa đúng chuẩn. Không dùng dây nối dài cho dòng sạc liên tục." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Có cần lắp trụ sạc riêng không?", answer: "Không bắt buộc. Bộ sạc di động đi kèm đủ dùng, trụ riêng chỉ cần khi muốn sạc nhanh hơn." },
        { question: "Sạc qua đêm có làm hỏng pin?", answer: "Bộ quản lý pin tự ngắt khi đầy, nên sạc qua đêm không gây hại nếu dùng đúng phụ kiện." },
      ] },
    ],
  },
  {
    slug: "bao-duong-pin-mua-mua",
    title: "Bảo dưỡng pin xe điện mùa mưa",
    seoDescription: "Các bước kiểm tra pin và hệ thống sạc trước mùa mưa để tránh hư hỏng do ẩm.",
    blocks: [
      { type: "rich-text", heading: "Kiểm tra giắc sạc", text: "Vệ sinh và làm khô giắc sạc trước khi cắm. Nếu thấy dấu gỉ sét hoặc nhựa chảy, dừng sạc và đặt lịch kiểm tra tại showroom." },
      { type: "rich-text", heading: "Tránh ngập nước", text: "Không di chuyển qua vùng nước cao quá 30 cm. Sau khi đi mưa lớn, để xe khô tự nhiên và kiểm tra khoang pin ở lần bảo dưỡng gần nhất." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Pin có chống nước hoàn toàn?", answer: "Hệ thống pin đạt chuẩn chống bụi và nước theo thiết kế, nhưng không nên ngâm hoặc để nước dâng quá mức khuyến cáo." },
      ] },
    ],
  },
  {
    slug: "tinh-chi-phi-lan-banh",
    title: "Tính chi phí lăn bánh trước khi đặt cọc",
    seoDescription: "Cách tính thuế trước bạ, phí biển số và các khoản phí khác khi mua xe điện.",
    blocks: [
      { type: "rich-text", heading: "Ba khoản chính", text: "Chi phí lăn bánh gồm thuế trước bạ, phí cấp biển số và phí đăng kiểm. Xe điện đang được ưu đãi thuế trước bạ theo quy định hiện hành." },
      { type: "rich-text", heading: "Dùng công cụ dự toán", text: "Trang Dự toán giá lăn bánh tính sẵn theo tỉnh/thành, loại xe và giá niêm yết để bạn so sánh trước khi đặt cọc." },
      { type: "cta", title: "Dự toán ngay", text: "Chọn tỉnh và dòng xe để xem tổng chi phí lăn bánh.", cta: { label: "Mở công cụ", href: "/on-road" } },
    ],
  },
  {
    slug: "chon-goi-thue-pin",
    title: "Chọn gói thuê pin hay mua kèm pin",
    seoDescription: "So sánh chi phí thuê pin theo km và mua pin kèm xe cho từng nhu cầu sử dụng.",
    blocks: [
      { type: "rich-text", heading: "Khi nào nên thuê pin", text: "Nếu quãng đường mỗi tháng dưới 1.500 km, gói thuê pin thường có tổng chi phí thấp hơn và giảm rủi ro suy giảm dung lượng." },
      { type: "rich-text", heading: "Khi nào nên mua pin", text: "Khách chạy nhiều, giữ xe dài hạn hoặc cần chủ động quãng đường nên cân nhắc mua pin kèm xe." },
      { type: "vehicle-grid", heading: "Dòng xe đang có gói thuê pin", vehicles: [{ slug: "lv-mini-m4" }, { slug: "lv-urban-c5" }, { slug: "lv-5-suv" }] },
    ],
  },
  {
    slug: "lai-thu-xe-dien-lan-dau",
    title: "Lái thử xe điện lần đầu: cần chuẩn bị gì",
    seoDescription: "Giấy tờ, thời gian và những điểm nên thử khi lái thử xe điện lần đầu.",
    blocks: [
      { type: "rich-text", heading: "Giấy tờ cần mang", text: "Bằng lái còn hiệu lực và CCCD là đủ cho một buổi lái thử tại showroom. Lịch hẹn nên đặt trước 1-2 ngày." },
      { type: "rich-text", heading: "Nên thử những gì", text: "Thử phanh tái sinh ở hai mức, kiểm tra tầm nhìn và ghế sau, chạy thử một đoạn đường xấu để cảm nhận độ êm." },
      { type: "cta", title: "Đặt lịch lái thử", text: "Chọn showroom và khung giờ phù hợp, xác nhận trong 2 phút.", cta: { label: "Đăng ký lái thử", href: "/test-drive" } },
    ],
  },
  {
    slug: "sac-nhanh-dc-va-sac-ac",
    title: "Sạc nhanh DC và sạc AC khác nhau thế nào",
    seoDescription: "Phân biệt sạc DC, sạc AC và cách chọn trụ sạc phù hợp trên đường dài.",
    blocks: [
      { type: "rich-text", heading: "Sạc AC", text: "Sạc AC dùng điện xoay chiều, công suất thấp hơn, phù hợp sạc qua đêm tại nhà hoặc trụ 11-22 kW." },
      { type: "rich-text", heading: "Sạc DC", text: "Sạc DC chuyển đổi trong trụ, công suất cao, dùng khi cần sạc nhanh trên đường dài. Pin thường sạc nhanh nhất trong khoảng 20-80%." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Sạc DC thường xuyên có hại pin?", answer: "Không đáng lo nếu không sạc DC liên tục mỗi ngày; pin có hệ thống quản lý nhiệt và giới hạn dòng." },
      ] },
    ],
  },
  {
    slug: "bao-hanh-pin-dieu-kien",
    title: "Bảo hành pin: điều kiện và quy trình",
    seoDescription: "Thời hạn, điều kiện áp dụng và quy trình tiếp nhận bảo hành pin xe điện.",
    blocks: [
      { type: "rich-text", heading: "Thời hạn", text: "Pin được bảo hành theo chính sách công bố tại thời điểm mua. Vui lòng kiểm tra phiếu bảo hành đi kèm hợp đồng." },
      { type: "rich-text", heading: "Quy trình", text: "Đặt lịch tại showroom, kỹ thuật viên kiểm tra dung lượng và lịch sử sạc, sau đó xác nhận phương án xử lý trong 3-5 ngày làm việc." },
      { type: "cta", title: "Cần kiểm tra pin?", text: "Đặt lịch dịch vụ tại showroom gần nhất.", cta: { label: "Đặt lịch dịch vụ", href: "/service" } },
    ],
  },
  {
    slug: "thu-cu-doi-moi-quy-trinh",
    title: "Thu cũ đổi mới: quy trình 4 bước",
    seoDescription: "Gửi thông tin xe cũ, nhận báo giá, xác nhận và trừ thẳng vào giá xe mới.",
    blocks: [
      { type: "rich-text", heading: "Bước 1-2", text: "Gửi ảnh và thông tin xe cũ trên trang Thu cũ đổi mới. Đội ngũ định giá phản hồi trong 24 giờ làm việc." },
      { type: "rich-text", heading: "Bước 3-4", text: "Mang xe đến showroom để kiểm tra, xác nhận giá trị và trừ trực tiếp vào đơn hàng xe mới." },
      { type: "cta", title: "Bắt đầu định giá", text: "Chỉ mất 3 phút để gửi thông tin xe cũ.", cta: { label: "Gửi thông tin", href: "/trade-in" } },
    ],
  },
];

const CAMPAIGNS = [
  { code: "SEED27C1", name: "Ra mắt ưu đãi xuân", channel: "BANNER", objective: "SALES", budgetVnd: "800000000", days: 45 },
  { code: "SEED27C2", name: "Nhắc lịch lái thử", channel: "EMAIL", objective: "LEADS", budgetVnd: "120000000", days: 30 },
  { code: "SEED27C3", name: "Chăm sóc khách hàng cũ", channel: "SMS", objective: "SALES", budgetVnd: "90000000", days: 60 },
  { code: "SEED27C4", name: "Chiến dịch thu cũ đổi mới", channel: "SOCIAL", objective: "TRAFFIC", budgetVnd: "150000000", days: 50 },
];

/* ------------------------------------------------------------------ seed */

async function ensurePromotions(token, modelIds) {
  const existing = await api("/admin/promotions", { token });
  const codes = new Set((Array.isArray(existing.data) ? existing.data : []).map((row) => row.code));
  for (const item of PROMOTIONS) {
    if (codes.has(item.code)) {
      skip("promotion", item.code);
      continue;
    }
    if (DRY) {
      console.log(`PLAN  promotion ${item.code}`);
      record("promotion");
      continue;
    }
    const response = await api("/admin/promotions", {
      method: "POST",
      token,
      body: {
        code: item.code,
        name: item.name,
        description: item.description,
        discountType: item.discountType,
        discountValue: item.discountValue,
        maxDiscountVnd: item.maxDiscountVnd,
        minVehiclePriceVnd: item.minVehiclePriceVnd,
        startsAt: today(),
        endsAt: new Date(Date.now() + item.days * 24 * 60 * 60 * 1000).toISOString(),
        stacking: item.stacking,
        modelIds,
        excludedTrimIds: [],
      },
    });
    if (response.status >= 200 && response.status < 300) {
      record("promotion");
      console.log(`CREATE promotion ${item.code}`);
      if (response.data?.status && response.data.status !== "ACTIVE") {
        const activate = await api(`/admin/promotions/${response.data.id}`, { method: "PATCH", token, body: { status: "ACTIVE" } });
        console.log(`  activate ${item.code} -> ${activate.status}`);
      }
    } else {
      fail("promotion", response);
    }
  }
}

async function ensureCoupons(token) {
  const existing = await api("/admin/coupons", { token });
  const codes = new Set((Array.isArray(existing.data) ? existing.data : []).map((row) => row.code));
  for (const item of COUPONS) {
    if (codes.has(item.code)) {
      skip("coupon", item.code);
      continue;
    }
    if (DRY) {
      console.log(`PLAN  coupon ${item.code}`);
      record("coupon");
      continue;
    }
    const response = await api("/admin/coupons", {
      method: "POST",
      token,
      body: {
        code: item.code,
        name: item.name,
        discountType: item.discountType,
        discountValue: item.discountValue,
        ...(item.maxDiscountVnd ? { maxDiscountVnd: item.maxDiscountVnd } : {}),
        ...(item.minOrderVnd ? { minOrderVnd: item.minOrderVnd } : {}),
        startsAt: today(),
        endsAt: new Date(Date.now() + item.days * 24 * 60 * 60 * 1000).toISOString(),
        usageLimit: item.usageLimit,
        perUserLimit: item.perUserLimit,
      },
    });
    if (response.status >= 200 && response.status < 300) {
      record("coupon");
      console.log(`CREATE coupon ${item.code}`);
    } else {
      fail("coupon", response);
    }
  }
}

async function ensureBanners(token) {
  const existing = await api("/admin/banners", { token });
  const titles = new Set((Array.isArray(existing.data) ? existing.data : []).map((row) => row.title));
  for (const item of BANNERS) {
    if (titles.has(item.title)) {
      skip("banner", item.title);
      continue;
    }
    if (DRY) {
      console.log(`PLAN  banner ${item.title}`);
      record("banner");
      continue;
    }
    const response = await api("/admin/banners", {
      method: "POST",
      token,
      body: {
        title: item.title,
        subtitle: item.subtitle,
        imageUrl: item.imageUrl,
        linkUrl: item.linkUrl,
        placement: item.placement,
        priority: item.priority,
      },
    });
    if (response.status >= 200 && response.status < 300) {
      record("banner");
      console.log(`CREATE banner ${item.title}`);
      if (response.data?.status !== "ACTIVE") {
        const activate = await api(`/admin/banners/${response.data.id}/status`, { method: "PATCH", token, body: { status: "ACTIVE" } });
        console.log(`  activate banner -> ${activate.status}`);
      }
    } else {
      fail("banner", response);
    }
  }
}

async function ensureCms(token) {
  const existing = await api("/admin/cms/pages?limit=100", { token });
  const rows = existing.data?.data ?? [];
  const slugs = new Set(rows.map((row) => row.slug));
  for (const page of CMS_PAGES) {
    if (slugs.has(page.slug)) {
      skip("cms", page.slug);
      continue;
    }
    if (DRY) {
      console.log(`PLAN  cms ${page.slug}`);
      record("cms");
      continue;
    }
    const created = await api("/admin/cms/pages", {
      method: "POST",
      token,
      body: { slug: page.slug, title: page.title, blocks: page.blocks, seoDescription: page.seoDescription },
    });
    if (created.status < 200 || created.status >= 300) {
      fail("cms", created);
      continue;
    }
    const published = await api(`/admin/cms/pages/${created.data.id}/publish`, { method: "POST", token });
    if (published.status >= 200 && published.status < 300) {
      record("cms");
      console.log(`CREATE cms ${page.slug} (published)`);
    } else {
      fail("cms publish", published);
    }
  }
}

async function ensureCampaigns(token) {
  const existing = await api("/admin/campaigns", { token });
  const codes = new Set((Array.isArray(existing.data) ? existing.data : []).map((row) => row.code));
  for (const item of CAMPAIGNS) {
    if (codes.has(item.code)) {
      skip("campaign", item.code);
      continue;
    }
    if (DRY) {
      console.log(`PLAN  campaign ${item.code}`);
      record("campaign");
      continue;
    }
    const response = await api("/admin/campaigns", {
      method: "POST",
      token,
      body: {
        code: item.code,
        name: item.name,
        channel: item.channel,
        objective: item.objective,
        budgetVnd: item.budgetVnd,
        startsAt: today(),
        endsAt: new Date(Date.now() + item.days * 24 * 60 * 60 * 1000).toISOString(),
      },
    });
    if (response.status >= 200 && response.status < 300) {
      record("campaign");
      console.log(`CREATE campaign ${item.code}`);
    } else {
      fail("campaign", response);
    }
  }
}

async function ensureSlots(token, dealers) {
  const times = ["09:00", "14:00", "16:30"];
  const days = 10 * SCALE;
  for (const dealer of dealers) {
    for (let offset = 1; offset <= days; offset++) {
      const date = dayIso(offset);
      const existing = await api(`/test-drive-slots?dealerId=${encodeURIComponent(dealer.id)}&date=${date}`);
      const taken = new Set((Array.isArray(existing.data) ? existing.data : []).map((slot) => slot.startTime));
      for (const startTime of times) {
        if (taken.has(startTime)) {
          skip("slot", `${dealer.name} ${date} ${startTime}`);
          continue;
        }
        if (DRY) {
          record("slot");
          continue;
        }
        const response = await api("/admin/test-drive-slots", {
          method: "POST",
          token,
          body: { dealerId: dealer.id, date, startTime, capacity: 3 },
        });
        if (response.status >= 200 && response.status < 300) {
          record("slot");
        } else if (response.status === 409) {
          skip("slot", `${dealer.name} ${date} ${startTime} (race)`);
        } else {
          fail("slot", response);
        }
      }
    }
  }
  console.log(`slots processed for ${dealers.length} dealers x ${days} days x ${times.length} times`);
}

async function ensureUnits(token, dealers, models) {
  const existing = await api("/admin/inventory", { token });
  const rows = existing.data?.units ?? existing.data?.data ?? (Array.isArray(existing.data) ? existing.data : []);
  const vins = new Set(rows.map((row) => row.vin).filter(Boolean));
  const target = 4 * SCALE;
  let created = 0;
  let index = 0;
  for (const dealer of dealers) {
    for (let n = 0; n < target; n++) {
      const model = models[(index + n) % models.length];
      const trim = model.trims?.[0];
      const vin = `LVSEED27${String(index * target + n + 1).padStart(5, "0")}`;
      index++;
      if (vins.has(vin)) {
        skip("unit", vin);
        continue;
      }
      if (DRY) {
        record("unit");
        continue;
      }
      const response = await api("/admin/inventory/vehicle-units", {
        method: "POST",
        token,
        body: { dealerId: dealer.id, modelId: model.id, ...(trim ? { trimId: trim.id } : {}), vin },
      });
      if (response.status >= 200 && response.status < 300) {
        vins.add(vin);
        created++;
        record("unit");
      } else {
        fail("unit", response);
      }
    }
  }
  console.log(`units created ${created}`);
}

async function main() {
  console.log(`target ${API} dryRun=${DRY} scale=${SCALE}`);
  const login = await api("/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD },
  });
  if (login.status !== 200 && login.status !== 201) {
    console.error(`login failed ${login.status}: ${JSON.stringify(login.data).slice(0, 160)}`);
    process.exit(1);
  }
  const token = login.data.token;
  if (login.data.user?.role !== "ADMIN") {
    console.error(`login role is ${login.data.user?.role}, ADMIN required`);
    process.exit(1);
  }
  console.log(`login ok role=${login.data.user.role}`);

  const catalog = await api("/vehicles?limit=100");
  const models = catalog.data?.data ?? [];
  if (models.length === 0) {
    console.error("catalog returned no models");
    process.exit(1);
  }
  const modelIds = models.map((model) => model.id);

  const dealersResponse = await api("/admin/dealers", { token });
  const dealers = Array.isArray(dealersResponse.data) ? dealersResponse.data.filter((row) => row.status !== "INACTIVE") : [];
  console.log(`catalog models=${models.length} active dealers=${dealers.length}`);

  await ensurePromotions(token, modelIds);
  await ensureCoupons(token);
  await ensureBanners(token);
  await ensureCms(token);
  await ensureCampaigns(token);
  await ensureUnits(token, dealers, models);
  await ensureSlots(token, dealers);

  console.log("SUMMARY");
  for (const [kind, value] of Object.entries(counts).sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${kind}: ${value}`);
  }
  const failures = Object.entries(counts).filter(([kind]) => kind.endsWith("(failed)"));
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
