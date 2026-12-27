#!/usr/bin/env node
/**
 * Idempotent demo-data seeding through the public/admin HTTP API.
 *
 * Why not the Prisma seed: `prisma/seed.ts` refuses a non-local database
 * (ALLOW_PRODUCTION_SEED) and resets rows, while this script only *adds*
 * missing records and never touches existing ones. It needs no database
 * credentials — only an ADMIN login on the target deployment.
 *
 * Configuration comes from an env file, so no credentials belong on a command
 * line (shell history, CI logs) or in the repository:
 *   - first existing file of `.env.seed`, `.env`, `apps/api/.env`, or the
 *     `--env-file=` / `SEED_ENV_FILE` path;
 *   - only `SEED_*` keys are read, so other secrets in those files are ignored;
 *   - a value already exported in the shell always wins over the file.
 *
 * Keys:
 *   SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD   required (ADMIN role)
 *   SEED_API_URL                            default http://localhost:4000/api/v1
 *   SEED_DRY_RUN=true                       print the plan, write nothing
 *   SEED_SCALE                              multiplicand for days/units (default 1)
 *   SEED_HTTP_TIMEOUT_MS, SEED_HTTP_RETRIES per-request timeout/retry budget
 *
 * Usage: pnpm seed:api [--dry-run] [--verify] [--scale=2] [--api=URL] [--env-file=PATH]
 */
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSeedEnvFiles } from "./lib/seed-env.mjs";
import { createApiClient } from "./lib/seed-http.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const USAGE = `seed-production-api - add missing demo data through the admin HTTP API

  --dry-run            print what would be created, write nothing
  --verify             read current totals and exit (no writes)
  --scale=N            multiply slot days and units per dealer (default 1)
  --api=URL            override SEED_API_URL
  --env-file=PATH      read SEED_* keys from PATH (default: .env.seed, .env, apps/api/.env)
  -h, --help           show this help

Env file keys: SEED_API_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD,
SEED_DRY_RUN, SEED_SCALE, SEED_HTTP_TIMEOUT_MS, SEED_HTTP_RETRIES.
Only SEED_* keys are read; nothing is printed except counts.`;

function parseArgs(argv) {
  const options = { dryRun: false, verify: false, help: false, scale: null, api: null, envFile: null, unknown: [] };
  for (const raw of argv) {
    const arg = raw.trim();
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("--scale=")) options.scale = Number(arg.slice("--scale=".length));
    else if (arg.startsWith("--api=")) options.api = arg.slice("--api=".length);
    else if (arg.startsWith("--env-file=")) options.envFile = arg.slice("--env-file=".length);
    else options.unknown.push(arg);
  }
  return options;
}

const argv = parseArgs(process.argv.slice(2));

if (argv.help) {
  console.log(USAGE);
  process.exit(0);
}

if (argv.unknown.length > 0) {
  console.error(`Unknown argument(s): ${argv.unknown.join(" ")}\n\n${USAGE}`);
  process.exit(2);
}

const envFiles = argv.envFile
  ? [argv.envFile]
  : process.env.SEED_ENV_FILE
    ? [process.env.SEED_ENV_FILE]
    : [".env.seed", ".env", join("apps", "api", ".env")];

const usedEnvFiles = loadSeedEnvFiles({ root: ROOT, files: envFiles, env: process.env });

const API = (argv.api ?? process.env.SEED_API_URL ?? "http://localhost:4000/api/v1").replace(/\/+$/, "");
const EMAIL = process.env.SEED_ADMIN_EMAIL;
const PASSWORD = process.env.SEED_ADMIN_PASSWORD;
const DRY = argv.dryRun || process.env.SEED_DRY_RUN === "true";
const VERIFY = argv.verify;
const SCALE = Math.max(1, Number(argv.scale ?? process.env.SEED_SCALE ?? 1) || 1);

if (!/^https?:\/\//.test(API)) {
  console.error(`SEED_API_URL must start with http:// or https:// (got: ${API})`);
  process.exit(2);
}

if (!EMAIL || !PASSWORD) {
  console.error(
    "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required (ADMIN role). Put them in .env.seed or the shell.",
  );
  process.exit(2);
}

const TIMEOUT_MS = Number(process.env.SEED_HTTP_TIMEOUT_MS ?? 45_000);
const RETRIES = Number(process.env.SEED_HTTP_RETRIES ?? 3);
const api = createApiClient({ baseUrl: API, timeoutMs: TIMEOUT_MS, retries: RETRIES });

const counts = {};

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
  { code: "SEED27P1", name: "Ưu đãi đặt cọc sớm tháng 2", description: "Giảm 2,5% cho khách đặt cọc trong 10 ngày đầu tháng.", discountType: "PERCENTAGE", discountValue: 250, maxDiscountVnd: 45_000_000, minVehiclePriceVnd: 0, stacking: "EXCLUSIVE", days: 40 },
  { code: "SEED27P2", name: "Ưu đãi khách doanh nghiệp", description: "Giảm 4% cho hợp đồng từ 5 xe trở lên.", discountType: "PERCENTAGE", discountValue: 400, maxDiscountVnd: 200_000_000, minVehiclePriceVnd: 0, stacking: "EXCLUSIVE", days: 100 },
  { code: "SEED27P3", name: "Hỗ trợ lắp đặt trụ sạc", description: "Tặng 12 triệu phí lắp đặt trụ sạc tại nhà.", discountType: "FIXED", discountValue: 12_000_000, minVehiclePriceVnd: 500_000_000, stacking: "STACKABLE", days: 70 },
  { code: "SEED27P4", name: "Ưu đãi xe giao ngay", description: "Giảm 9 triệu cho xe có sẵn tại showroom.", discountType: "FIXED", discountValue: 9_000_000, minVehiclePriceVnd: 0, stacking: "EXCLUSIVE", days: 25 },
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
  { code: "SEED27Q1", name: "Giảm 2 triệu phí giao xe", discountType: "FIXED", discountValue: "2000000", minOrderVnd: "0", usageLimit: 120, perUserLimit: 1, days: 45 },
  { code: "SEED27Q2", name: "Giảm 1% cho đơn đầu tiên", discountType: "PERCENTAGE", discountValue: "100", maxDiscountVnd: "15000000", minOrderVnd: "0", usageLimit: 200, perUserLimit: 1, days: 60 },
  { code: "SEED27Q3", name: "Ưu đãi cư dân đô thị", discountType: "FIXED", discountValue: "3500000", minOrderVnd: "250000000", usageLimit: 80, perUserLimit: 1, days: 50 },
  { code: "SEED27Q4", name: "Giảm 2,5% xe 7 chỗ", discountType: "PERCENTAGE", discountValue: "250", maxDiscountVnd: "30000000", minOrderVnd: "0", usageLimit: 60, perUserLimit: 1, days: 40 },
  { code: "SEED27Q5", name: "Hỗ trợ phí đăng kiểm", discountType: "FIXED", discountValue: "1500000", minOrderVnd: "0", usageLimit: 150, perUserLimit: 1, days: 80 },
  { code: "SEED27Q6", name: "Ưu đãi khách hàng thân thiết", discountType: "PERCENTAGE", discountValue: "180", maxDiscountVnd: "18000000", minOrderVnd: "300000000", usageLimit: 70, perUserLimit: 2, days: 90 },
  { code: "SEED27Q7", name: "Giảm 4 triệu khi thu cũ", discountType: "FIXED", discountValue: "4000000", minOrderVnd: "400000000", usageLimit: 60, perUserLimit: 1, days: 55 },
  { code: "SEED27Q8", name: "Ưu đãi cuối tháng", discountType: "PERCENTAGE", discountValue: "220", maxDiscountVnd: "22000000", minOrderVnd: "0", usageLimit: 90, perUserLimit: 1, days: 20 },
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
  {
    slug: "kiem-tra-pin-truoc-chuyen-di-dai",
    title: "Kiểm tra pin trước chuyến đi dài",
    seoDescription: "Năm bước kiểm tra nhanh để chuyến đi xa bằng xe điện không bị gián đoạn vì pin.",
    blocks: [
      { type: "rich-text", heading: "Kiểm tra mức pin và điểm sạc", text: "Đặt mức pin tối thiểu 80% trước khi khởi hành và thêm một điểm sạc dự phòng trên tuyến. Với chặng dài hơn 250 km, nên chia thành hai điểm dừng sạc." },
      { type: "rich-text", heading: "Kiểm tra nhiệt độ và lốp", text: "Nhiệt độ pin tăng làm giảm tốc độ sạc nhanh. Buổi trưa hè nên sạc ở trụ có mái che và kiểm tra áp suất lốp trước khi lên đường." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Có cần sạc đầy 100% trước khi đi xa?", answer: "Không nhất thiết. Sạc đến 90% thường tiết kiệm thời gian hơn và vẫn đủ cho phần lớn hành trình." },
      ] },
    ],
  },
  {
    slug: "lai-xe-dien-duong-doc",
    title: "Lái xe điện trên đường đốc",
    seoDescription: "Cách dùng phanh tái sinh và chế độ lái khi lên xuống đốc bằng xe điện.",
    blocks: [
      { type: "rich-text", heading: "Lên đốc", text: "Chọn chế độ lái mạnh hơn và giữ chân ga ổn định. Mô-men xoắn của động cơ điện có sẵn từ vòng quay thấp nên xe lên đốc êm hơn xe xăng cùng công suất." },
      { type: "rich-text", heading: "Xuống đốc", text: "Dùng phanh tái sinh ở mức cao để giảm tốc và thu hồi năng lượng. Không nên về số trung gian và phanh liên tục trong thời gian dài." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Pin có bị nóng khi lên đốc dài?", answer: "Hệ thống quản lý nhiệt sẽ giới hạn công suất nếu cần; hiện tượng này thường hết sau vài phút khi xe chạy chậm lại." },
      ] },
    ],
  },
  {
    slug: "chon-cap-sac-dc-phu-hop",
    title: "Chọn cáp sạc DC phù hợp",
    seoDescription: "Phân biệt chuẩn cắm, chiều dài cáp và công suất trụ sạc DC khi đi đường dài.",
    blocks: [
      { type: "rich-text", heading: "Chuẩn cắm", text: "Kiểm tra chuẩn cắm của xe trước khi chọn trụ sạc công cộng. Cáp đi kèm thường là cáp AC; cáp DC thường có sẵn tại trụ." },
      { type: "rich-text", heading: "Chiều dài và công suất", text: "Cáp 5 m đủ cho hầu hết trụ đứng. Công suất sạc thực tế bị giới hạn bởi cả xe và trụ, nên trụ 180 kW không có nghĩa xe nhận đủ 180 kW." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Có cần mua cáp DC riêng?", answer: "Không, trừ khi bạn thường xuyên dùng trụ không có cáp. Kiểm tra xe hỗ trợ công suất tối đa trước khi mua." },
      ] },
    ],
  },
  {
    slug: "chi-phi-bao-duong-xe-dien",
    title: "Chi phí bảo dưỡng xe điện",
    seoDescription: "Các hạng mục bảo dưỡng định kỳ của xe điện và cách kiểm soát chi phí.",
    blocks: [
      { type: "rich-text", heading: "Ít hạng mục hơn xe xăng", text: "Xe điện không có dầu máy, bugi hay hộp số nhiều cấp. Bảo dưỡng chủ yếu là lốp, phanh, hệ thống làm mát pin và kiểm tra phần mềm." },
      { type: "rich-text", heading: "Lịch bảo dưỡng", text: "Nên kiểm tra mỗi 12 tháng hoặc 20.000 km, tùy điều kiện sử dụng. Vệ sinh khoang pin và kiểm tra giắc sạc là hạng mục quan trọng ở khí hậu nóng ẩm." },
      { type: "cta", title: "Đặt lịch bảo dưỡng", text: "Chọn showroom và khung giờ phù hợp.", cta: { label: "Đặt lịch dịch vụ", href: "/service" } },
    ],
  },
  {
    slug: "bao-hiem-xe-dien-nhung-dieu-can-biet",
    title: "Bảo hiểm xe điện: những điều cần biết",
    seoDescription: "Phạm vi bảo hiểm thân vỏ, pin và trách nhiệm dân sự khi sở hữu xe điện.",
    blocks: [
      { type: "rich-text", heading: "Bảo hiểm vật chất", text: "Gói bảo hiểm thân vỏ cần ghi rõ phạm vi với hệ thống pin và phụ kiện sạc. Một số hợp đồng loại trừ thiệt hại do ngập nước, nên đọc kỹ điều khoản." },
      { type: "rich-text", heading: "Trách nhiệm dân sự", text: "Bảo hiểm bắt buộc chỉ chi trả cho bên thứ ba. Nên cân nhắc gói tự nguyện bổ sung cho tài xế và hành khách." },
    ],
  },
  {
    slug: "phu-kien-can-thiet-cho-xe-dien",
    title: "Phụ kiện cần thiết cho xe điện",
    seoDescription: "Danh sách phụ kiện nên có trong xe điện để sạc và di chuyển thuận tiện.",
    blocks: [
      { type: "rich-text", heading: "Bộ sạc và cáp", text: "Bộ sạc di động, cáp AC dự phòng và đầu chuyển đổi phù hợp là ba món nên có. Kiểm tra công suất bộ sạc khớp với giới hạn của xe." },
      { type: "rich-text", heading: "Phụ kiện nội thất", text: "Tấm lót cốp, thảm chống nước và giá để đồ giúp vệ sinh nhanh hơn trong mùa mưa." },
      { type: "cta", title: "Xem phụ kiện", text: "Chọn phụ kiện tương thích với dòng xe của bạn.", cta: { label: "Mở danh mục", href: "/accessories" } },
    ],
  },
  {
    slug: "sac-pin-tai-chung-cu",
    title: "Sạc pin tại chung cư",
    seoDescription: "Thủ tục và lưu ý khi lắp thiết bị sạc xe điện trong bãi đỗ chung cư.",
    blocks: [
      { type: "rich-text", heading: "Xin ý kiến ban quản lý", text: "Cần đăng ký với ban quản lý trước khi lắp thiết bị sạc. Nhiều chung cư yêu cầu dùng trụ sạc dùng chung hoặc hạn chế công suất." },
      { type: "rich-text", heading: "Tách riêng đồng hồ", text: "Nên lắp đồng hồ riêng để tính đúng chi phí điện. Dùng aptomat và dây đủ tiết diện; không chia sẻ ổ cắm với thiết bị công suất lớn khác." },
      { type: "faq", heading: "Câu hỏi thường gặp", items: [
        { question: "Chung cư không cho lắp trụ riêng?", answer: "Có thể dùng trụ sạc chung hoặc sạc AC công suất thấp tại vị trí được duyệt; hãy trao đổi với ban quản lý trước." },
      ] },
    ],
  },
  {
    slug: "kinh-nghiem-mua-xe-dien-tra-gop",
    title: "Kinh nghiệm mua xe điện trả góp",
    seoDescription: "Cách tính khoản trả hàng tháng, chuẩn bị hồ sơ và tránh phí ẩn khi mua trả góp.",
    blocks: [
      { type: "rich-text", heading: "Tính tổng chi phí", text: "So sánh tổng tiền lãi, phí hồ sơ và bảo hiểm khoản vay thay vì chỉ nhìn khoản trả mỗi tháng. Kỳ hạn dài giảm áp lực tháng nhưng tăng tổng lãi." },
      { type: "rich-text", heading: "Hồ sơ cần chuẩn bị", text: "CCCD, chứng minh thu nhập và sao kê tài khoản 3 tháng gần nhất là bộ hồ sơ phổ biến. Tỷ lệ vay thường phụ thuộc điểm tín dụng và khoản trả trước." },
      { type: "cta", title: "Tính khoản trả", text: "Dùng công cụ ước tính để xem lịch trả nợ theo kỳ hạn.", cta: { label: "Mở máy tính", href: "/finance" } },
    ],
  },
  {
    slug: "so-sanh-xe-dien-5-cho-va-7-cho",
    title: "So sánh xe điện 5 chỗ và 7 chỗ",
    seoDescription: "Khác biệt về không gian, tầm hoạt động và chi phí sử dụng giữa xe 5 chỗ và 7 chỗ.",
    blocks: [
      { type: "rich-text", heading: "Nhu cầu sử dụng", text: "Xe 5 chỗ phù hợp gia đình nhỏ và đi phố; xe 7 chỗ cần thiết khi thường xuyên chở đủ người hoặc cần khoang hành lý lớn." },
      { type: "rich-text", heading: "Tầm hoạt động và chi phí", text: "Xe 7 chỗ thường nặng hơn nên tiêu thụ điện cao hơn. Nếu chủ yếu đi trong phố, xe 5 chỗ tiết kiệm hơn theo mỗi km." },
      { type: "vehicle-grid", heading: "Mẫu xe để so sánh", vehicles: [{ slug: "lv-5-suv" }, { slug: "lv-7-mpv" }, { slug: "lv-7-prestige" }] },
    ],
  },
  {
    slug: "dat-lich-bao-duong-dinh-ky",
    title: "Đặt lịch bảo dưỡng định kỳ",
    seoDescription: "Quy trình đặt lịch, thời gian chờ và giấy tờ cần mang khi bảo dưỡng xe điện.",
    blocks: [
      { type: "rich-text", heading: "Đặt lịch trước", text: "Nên đặt lịch trước 2-3 ngày để chọn khung giờ phù hợp. Buổi sáng các ngày trong tuần thường ít khách hơn cuối tuần." },
      { type: "rich-text", heading: "Chuẩn bị giấy tờ", text: "Mang theo giấy đăng ký xe và phiếu bảo hành. Nếu có lỗi cần báo trước để kỹ thuật viên chuẩn bị linh kiện." },
      { type: "cta", title: "Đặt lịch ngay", text: "Chọn showroom gần nhất và khung giờ còn trống.", cta: { label: "Đặt lịch dịch vụ", href: "/service" } },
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
  const times = ["08:30", "10:00", "13:30", "15:00", "17:00"];
  const days = 30 * SCALE;
  // The global throttle is 600 requests/minute. Pacing slot writes keeps a
  // large first run under it instead of relying on 429 retries; leave unset
  // for a local API where the limit is far away.
  const delayMs = Math.max(0, Number(process.env.SEED_SLOT_DELAY_MS ?? 0) || 0);
  const pause = () => new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs));
  for (const dealer of dealers) {
    for (let offset = 1; offset <= days; offset++) {
      const date = dayIso(offset);
      // One public GET per (dealer, date) tells both a dry run and a real run
      // what already exists, so a rerun sends ~5 POSTs per empty day instead
      // of 5 duplicate POSTs and does not walk the rate limiter.
      const existing = await api(`/test-drive-slots?dealerId=${encodeURIComponent(dealer.id)}&date=${date}`);
      const taken = new Set((Array.isArray(existing.data) ? existing.data : []).map((slot) => slot.startTime));
      for (const startTime of times) {
        if (taken.has(startTime)) {
          counts["slot (skipped)"] = (counts["slot (skipped)"] ?? 0) + 1;
          continue;
        }
        if (DRY) {
          record("slot");
          continue;
        }
        if (delayMs > 0) await pause();
        // The (dealerId, date, startTime) unique index is the idempotency key;
        // a slot created by a concurrent run answers 409 and counts as skipped.
        const response = await api("/admin/test-drive-slots", {
          method: "POST",
          token,
          body: { dealerId: dealer.id, date, startTime, capacity: 3 },
        });
        if (response.status >= 200 && response.status < 300) {
          record("slot");
        } else if (response.status === 409) {
          counts["slot (skipped)"] = (counts["slot (skipped)"] ?? 0) + 1;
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
  const target = 8 * SCALE;
  let created = 0;
  let serial = 0;
  for (const dealer of dealers) {
    for (let n = 0; n < target; n++) {
      const model = models[(serial + n) % models.length];
      const trim = model.trims?.[0];
      const vin = `LVSEED27B${String(serial + n + 1).padStart(5, "0")}`;
      if (vins.has(vin)) {
        counts["unit (skipped)"] = (counts["unit (skipped)"] ?? 0) + 1;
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
    serial += target;
  }
  console.log(`units created ${created}`);
}

function asArray(data) {
  if (Array.isArray(data)) return data;
  return data?.data ?? data?.units ?? [];
}

/** Read-only snapshot. Also runs after a real seed so the result is visible. */
async function reportTotals(token, dealers) {
  const publicPromos = asArray((await api("/promotions")).data);
  const adminPromos = asArray((await api("/admin/promotions", { token })).data);
  const coupons = asArray((await api("/admin/coupons", { token })).data);
  const banners = asArray((await api("/admin/banners", { token })).data);
  const campaigns = asArray((await api("/admin/campaigns", { token })).data);
  const cmsPublic = asArray((await api("/cms/pages")).data);
  const cmsAdmin = asArray((await api("/admin/cms/pages?limit=100", { token })).data);
  const units = asArray((await api("/admin/inventory", { token })).data);

  const seedPromoCodes = new Set(PROMOTIONS.map((row) => row.code));
  const seedCouponCodes = new Set(COUPONS.map((row) => row.code));
  const seedCampaignCodes = new Set(CAMPAIGNS.map((row) => row.code));
  const seedBannerTitles = new Set(BANNERS.map((row) => row.title));
  const seedCmsSlugs = new Set(CMS_PAGES.map((row) => row.slug));

  const dealer = dealers[0];
  const tomorrow = dayIso(1);
  const slots = dealer
    ? asArray((await api(`/test-drive-slots?dealerId=${encodeURIComponent(dealer.id)}&date=${tomorrow}`)).data)
    : [];

  const rows = [
    ["promotions", `public=${publicPromos.length} admin=${adminPromos.length} seed=${adminPromos.filter((row) => seedPromoCodes.has(row.code)).length} active=${adminPromos.filter((row) => row.status === "ACTIVE").length}`],
    ["coupons", `total=${coupons.length} seed=${coupons.filter((row) => seedCouponCodes.has(row.code)).length}`],
    ["banners", `total=${banners.length} seed=${banners.filter((row) => seedBannerTitles.has(row.title)).length}`],
    ["campaigns", `total=${campaigns.length} seed=${campaigns.filter((row) => seedCampaignCodes.has(row.code)).length}`],
    ["cms pages", `public=${cmsPublic.length} admin=${cmsAdmin.length} seed=${cmsAdmin.filter((row) => seedCmsSlugs.has(row.slug)).length}`],
    ["vehicle units", `total=${units.length} seed=${units.filter((row) => String(row.vin ?? "").startsWith("LVSEED27")).length}`],
    ["slots", dealer ? `${dealer.name} ${tomorrow}: ${slots.length} (${slots.map((row) => row.startTime).join(",")})` : "no dealer"],
  ];

  console.log("TOTALS");
  for (const [label, value] of rows) console.log(`  ${label.padEnd(14)} ${value}`);
}

async function main() {
  console.log(`target ${API} dryRun=${DRY} verify=${VERIFY} scale=${SCALE}`);
  if (usedEnvFiles.length > 0) {
    console.log(`env file ${usedEnvFiles.map((entry) => `${entry.file} (${entry.keys} SEED_ keys)`).join(", ")}`);
  } else {
    console.log("env file none (values came from the shell)");
  }

  const login = await api("/auth/login", {
    method: "POST",
    body: { email: EMAIL, password: PASSWORD },
  });
  if (login.status !== 200 && login.status !== 201) {
    const message = typeof login.data === "object" ? login.data?.message : String(login.data).slice(0, 80);
    console.error(`login failed ${login.status}${message ? `: ${message}` : ""}`);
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

  if (VERIFY) {
    await reportTotals(token, dealers);
    return;
  }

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
  if (failures.length > 0) {
    process.exitCode = 1;
    return;
  }
  if (!DRY) await reportTotals(token, dealers);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
