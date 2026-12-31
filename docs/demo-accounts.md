# Tài khoản demo production — Lạc Việt EV

Tài liệu phục vụ demo đồ án: chứa URL production và tài khoản/mật khẩu của
mọi vai trò. Toàn bộ tài khoản dưới đây là **dữ liệu demo công khai** được
seed vào môi trường demo — không phải người dùng thật. Không ghi secret hạ
tầng (database password, token Render/Vercel, API key) vào tài liệu này.

Trang `/login` hiển thị sẵn khối **Tài khoản demo** gồm 5 vai trò chính
(quản trị viên, quản lý đại lý, nhân viên bán hàng, khách hàng, khách hàng demo
nhiều dữ liệu); bấm một dòng để đăng nhập nhanh và tự chuyển tới đúng trang
demo (`/admin`, `/seller`, `/me` hoặc storefront). Khi triển khai ngoài mục
đích demo, đặt `NEXT_PUBLIC_DEMO_ACCOUNTS=false` lúc build để ẩn khối này.

## URL production

| Thành phần | URL |
| --- | --- |
| Website (storefront + admin) | https://lacviet-ev.vercel.app |
| API backend | https://lacviet-ev-api.onrender.com/api/v1 |
| Health check | https://lacviet-ev-api.onrender.com/api/v1/health (`/health/live` là liveness nhẹ không đụng DB) |

Lưu ý vận hành Render/Neon: Render free tier ngủ sau ~15 phút không có traffic,
nên trước buổi demo hãy chủ động làm ấm API (chạy tay workflow `Warm API before
demo` hoặc gọi `/api/v1/health/live` ~90 giây trước khi mở web). Workflow
`keep-api-warm` **đã bỏ lịch tự động**, chỉ còn `workflow_dispatch` thủ công vì
schedule tự động từng giữ Render/Neon thức liên tục và đốt 26+ CU-hrs Neon
trong 4 ngày. API hiện dùng health check DB-free `/health/live`, Prisma kết nối
lazy, maintenance loop chỉ chạy khi có traffic thật (tự dừng sau 2 phút không
traffic để Neon scale-to-zero sau 5 phút), và StorefrontShell tự retry catalog
(timeout 25s + 2 retry) nếu gặp cold start. Vercel Functions chạy region `sin1`
(Singapore, gần Render và người dùng Việt Nam).

## Tài khoản theo vai trò

### Quản trị viên (ADMIN)

| Tài khoản | Mật khẩu | Dùng để demo |
| --- | --- | --- |
| `admin@autonova.local` | `Admin123!` | Dashboard admin đầy đủ: thống kê tài chính A–Z, finance insights, đơn hàng, hoàn tiền, payout, audit log, feature flags RAG, trợ lý AI admin |

Đường dẫn demo gợi ý sau khi đăng nhập admin:
- `/admin` — cockpit tổng quan
- `/admin/finance` — thống kê tài chính chi tiết (doanh thu, hoa hồng, payout, refund, coupon/campaign, theo model xe/hình thức pin) + export CSV
- `/admin/finance/owner` — cockpit tài chính chủ doanh nghiệp: báo cáo lãi lỗ (P&L), dòng tiền & công nợ, ngân sách chiến dịch, tập trung doanh thu, cảnh báo điều hành, kịch bản lợi nhuận/hoà vốn + xuất CSV board-pack
- `/admin/referrals` — hàng đợi giới thiệu: lọc theo trạng thái, phân trang, tổng hợp số lượng/phần thưởng, xác nhận chi thưởng cho lượt đủ điều kiện
- `/admin/fees` — quản trị quy tắc thuế & phí lăn bánh theo tỉnh (hiệu lực theo thời gian, chặn trùng khoảng, audit)
- `/admin/inventory` — sức khỏe kho xe: tuổi tồn theo khoảng, giá trị tồn, cảnh báo tồn lâu/giữ chỗ hết hạn, breakdown theo đại lý & dòng xe, giải phóng giữ chỗ hết hạn
- `/admin/audit` — nhật ký quản trị có bộ lọc server-side (từ khóa, hành động, đối tượng, khoảng ngày), phân trang và tải CSV
- `/admin/promotion-analytics` — hiệu quả khuyến mãi & phễu báo giá: tỷ lệ chuyển đổi quote→đơn, chiết khấu/GMV theo chương trình khuyến mãi, hiệu quả mã giảm giá, cảnh báo và CSV
- `/admin/service` — vận hành hậu mãi toàn hệ thống: lịch quá hạn/sắp tới, công suất slot, hiệu suất theo đại lý/dòng xe, xác nhận/bắt đầu/hoàn tất lịch bảo dưỡng
- `/admin/dealer-scorecard` — bảng điểm xếp hạng đại lý (bán hàng, sức khỏe đơn, lái thử, hậu mãi, tồn kho), công thức điểm minh bạch, cảnh báo và CSV
- `/admin/customers` — phân tích khách hàng: RFM & phân khúc, cohort retention, top khách hàng (email che), danh sách khách hàng lọc/sắp xếp/phân trang, cảnh báo và CSV tổng hợp
- `/admin/opportunities` — cơ hội chuyển đổi CRM: badge phân khúc RFM, gợi ý coupon theo phân khúc (kèm lý do), gửi offer vào hộp thư khách
- `/admin/chat-leads` — hàng đợi lead tư vấn từ chatbot: tìm kiếm/lọc, phân công showroom, ghi chú, cập nhật trạng thái (NEW/CONTACTED…), hiển thị liên hệ gọi lại
- `/admin/waitlist` — danh sách chờ nhận xe: lọc theo trạng thái, thông báo khách có tài khoản, cập nhật trạng thái; entry khách vãng lai báo trung thực không có hộp thư
- `/admin/loyalty` — khách hàng thân thiết: phân bố hạng, điểm, voucher, lọc theo hạng/từ khóa, top referrer (email che)
- `/admin/test-drives` — vận hành lái thử: phễu booking → hoàn tất/vắng mặt → đơn hàng, tỷ lệ chuyển đổi theo đại lý/dòng xe, công suất slot, lịch sắp tới, danh sách booking có thao tác xác nhận hoàn tất/vắng mặt (audit + thông báo khách) và CSV
- `/admin/marketing-pacing` — nhịp ngân sách chiến dịch: tiến độ chi vs thời gian, dự báo chi cuối kỳ/vượt ngân sách, ROAS, cảnh báo, đề xuất tái phân bổ ngân sách, chuỗi 14 ngày và CSV
- `/admin/analytics` — dashboard doanh thu/đơn, series theo thời gian, journey phễu growth (nguồn/chiến dịch/thiết bị/mẫu xe, unlinked), thí nghiệm A/B (`home_resume`, `pdp_cta`, `voucher_offer`) với cổng sample-size và trạng thái trung thực
- `/admin/reviews` — kiểm duyệt đánh giá đã mua, trả lời chính thức của showroom (hiển thị "Phản hồi từ Lạc Việt EV" trên PDP) và báo cáo tâm lý khách hàng
- `/admin/sales-strategy` — **Chiến lược doanh số AI**: bảng thống kê đánh giá (phân bố sao, sentiment, chủ đề tích cực/tiêu cực, xu hướng 90 ngày, tỷ lệ phản hồi) × doanh số/tồn kho theo mẫu xe, khuyến nghị chiến lược có bằng chứng + nút "Phân tích sâu bằng AI" (`/admin/sales-strategy/ai-brief`, DeepSeek/LongCat fallback brief quy tắc)
- `/admin/trade-in` — hàng đợi định giá xe cũ: nhận việc, chuyển bước thẩm định, gửi offer credit, từ chối
- `/admin/dealers` — danh sách showroom + sửa `vrUrl` (`/vr/<id>` của chính showroom hoặc URL https 360° bên ngoài)
- `/admin/seo` — audit SEO nội dung CMS & danh mục xe: điểm tổng, cảnh báo metadata/trùng lặp/ảnh chia sẻ/nội dung mỏng, link sửa nhanh
- `/admin/assistant` — trợ lý AI cho quản trị (hỏi về số liệu 30 ngày, chính sách)
- `/admin/feature-flags` — bật/tắt RAG, xem trạng thái index tri thức, nút reindex
- `/admin/catalog`, `/admin/marketing`, `/admin/cms`, `/admin/sellers`, `/admin/operations` — CRUD/duyệt tương ứng; `/seller` — KPI đại lý

### Khách hàng (CUSTOMER / người mua)

| Tài khoản | Mật khẩu | Ghi chú |
| --- | --- | --- |
| `customer@autonova.local` | `Customer123!` | Tài khoản khách cơ bản |
| `demo.customer001@autonova.local` … `demo.customer180@autonova.local` | `Customer123!` | 180 khách có lịch sử đơn/cọc/hoàn tiền/đánh giá/lái thử phong phú (đổi số 001–180) |
| `seed.customer.01@demo.lacviet.local` … `seed.customer.20@demo.lacviet.local` | `SeedDemo123!` | 20 khách thêm bằng chính luồng checkout thật (báo giá → đơn → mock-pay): mỗi người 3 đơn đặt cọc 10% đã thanh toán, đủ để demo cohort/RFM và danh sách đơn dày hơn. Đổi số 01–20. |

Production hiện có **222 tài khoản CUSTOMER** (dữ liệu kiểm chứng 2026-12-31).

Đường dẫn demo gợi ý:
- `/me` — tổng quan tài chính cá nhân, đơn hàng, thanh toán (thành công/thất bại/hết hạn), tư vấn AI cho người mua; khối **Hạng thành viên Lạc Việt Club**: xem điểm khả dụng, điểm trọn đời, điểm đã đổi, hạng thành viên và đổi quà (Voucher 1 triệu = 300 điểm, 3 triệu = 800 điểm, 6 triệu = 1500 điểm) → nhận mã voucher cá nhân `LOYAL-…` dùng một lần
- `/vehicles` → chọn xe → `/configurator` → checkout đặt cọc bằng mock payment
- `/vehicles` lọc theo từ khóa/danh mục ngay trên catalog tĩnh (lọc client-side sau hydration; URL `?q=` chia sẻ được)
- PDP `/vehicles/[slug]` → mục **Nhận thông báo khi có cập nhật** (`#waitlist`): nhập email (bắt buộc), chọn phiên bản (tuỳ chọn) và họ tên (tuỳ chọn) để đăng ký nhận thông báo; đánh giá đã mua hiển thị phản hồi chính thức của hãng
- Chatbot góc phải → bấm **"Để lại thông tin tư vấn"** → điền họ tên, số điện thoại (bắt buộc), email/nội dung (không bắt buộc) và tích đồng ý chia sẻ thông tin để tạo lead gọi lại
- `/recommend` — mô tả nhu cầu bằng chữ, hoặc bấm micro để **nói** (Chrome/Edge; trình duyệt không hỗ trợ thì nút tự ẩn) → AI điền và tìm xe ngay, kết quả kèm lý do khớp
- `/finance` — công cụ trả góp: trả thêm gốc, trả trước hạn một lần + phí, so sánh phương thức trả nợ, kiểm tra DTI/khả năng chi trả, xuất CSV lịch trả nợ
- `/on-road` — dự toán lăn bánh theo bảng phí hiện hành của từng tỉnh (trước bạ, biển số, phí bắt buộc)
- Header → **Phim giới thiệu** — xem phim ngắn của hãng; Chatbot góc phải — hỏi kiến thức xe/pin/thuê pin/bảo hành (RAG)

### Nhân viên bán hàng (SELLER)

| Tài khoản | Mật khẩu | Ghi chú |
| --- | --- | --- |
| `seller@autonova.local` | `Seller123!` | Seller gốc, gắn showroom flagship |
| `demo.seller01@autonova.local` … `demo.seller07@autonova.local` | `Seller123!` | 7 seller, mỗi người một showroom khác nhau (đổi số 01–07) |

Đường dẫn demo gợi ý:
- `/seller` — trung tâm chỉ số bán hàng của showroom: đơn, doanh thu, hoa hồng, payout, lái thử, tư vấn AI cho người bán (chỉ thấy dữ liệu showroom mình)

### Quản lý đại lý (DEALER_MANAGER)

| Tài khoản | Mật khẩu | Ghi chú |
| --- | --- | --- |
| `manager@autonova.local` | `Manager123!` | Manager gốc, gắn showroom flagship |
| `demo.manager01@autonova.local` … `demo.manager03@autonova.local` | `Manager123!` | 3 manager của 3 showroom đầu (đổi số 01–03) |

Manager vào `/admin` với phạm vi giới hạn đúng showroom mình (không thấy
dữ liệu showroom khác — demo phân quyền dealer-scope).

## Kịch bản demo end-to-end gợi ý cho thầy

1. **Người mua**: đăng nhập `demo.customer001@autonova.local` → `/me` xem
   tài chính cá nhân + hỏi tư vấn AI ("Tôi còn phải cọc bao nhiêu?") →
   đặt cọc một chiếc xe mới bằng mock checkout (thanh toán thành công ngay).
2. **Loyalty & voucher**: đăng nhập một khách có đơn đã thanh toán (ví dụ
   `demo.customer001@autonova.local` hoặc `seed.customer.01@demo.lacviet.local`)
   → `/me` xem điểm khả dụng/trọn đời/đã đổi và hạng → đổi Voucher 1 triệu/3
   triệu/6 triệu (300/800/1500 điểm) nếu đủ điểm → nhận mã cá nhân `LOYAL-…`
   dùng một lần cho đơn tiếp theo (coupon cá nhân bị từ chối với tài khoản khác).
3. **Chatbot RAG**: không cần đăng nhập, hỏi "Thuê pin cao cấp giá bao nhiêu
   một tháng?" hoặc "Chính sách hoàn cọc thế nào?" — trả lời có trích nguồn
   kiến thức nội bộ.
4. **Chat lead → admin xử lý**: trong chatbot bấm "Để lại thông tin tư vấn",
   điền form và tích đồng ý → admin vào `/admin/chat-leads` tìm/lọc lead, phân
   công showroom, thêm ghi chú và chuyển trạng thái sang CONTACTED (có mốc liên
   hệ đầu tiên).
5. **RFM & offer**: admin vào `/admin/opportunities` xem cơ hội (báo giá sắp hết
   hạn / lái thử chưa chốt đơn / khách có nguy cơ rời bỏ), đọc badge phân khúc
   RFM + coupon gợi ý, gửi offer vào hộp thư khách; khách thấy thông báo trong
   `/me`.
6. **Người bán**: đăng nhập `demo.seller01@autonova.local` → `/seller` xem
   chỉ số showroom + hỏi AI ("Đơn nào đang chờ xử lý?") — câu trả lời chỉ
   chứa dữ liệu showroom đó.
7. **Admin tài chính & vận hành**: đăng nhập `admin@autonova.local` →
   `/admin/finance` xem ma trận thanh toán (mock/VNPAY/VietQR × thành
   công/thất bại/hết hạn/hoàn), hàng đợi hoàn tiền, duyệt một refund, xem ROAS
   marketing → hỏi trợ lý AI admin tại `/admin/assistant`.
8. **Trả lời đánh giá trên PDP**: admin vào `/admin/reviews` trả lời một đánh
   giá đã mua → mở `/vehicles/[slug]#reviews` thấy khối "Phản hồi từ Lạc Việt
   EV" (text được escape, an toàn XSS); xem báo cáo tâm lý khách hàng cùng trang.
9. **Lời mời đánh giá sau giao xe**: xác nhận giao một đơn `ALLOCATED` (seller
   hoặc admin) → khách nhận thông báo `REVIEW_INVITE` trong hộp thư `/me`
   (email production đang tắt, chỉ inbox); replay/đồng thời không tạo trùng.
10. **Growth, journey & A/B**: vào `/admin/analytics` xem dashboard, series,
    journey (lọc nguồn/chiến dịch/thiết bị/mẫu xe, unlinked) và thí nghiệm A/B
    `home_resume` / `pdp_cta` / `voucher_offer` (cổng sample-size, trạng thái
    trung thực); kiểm tra 7 growth flag đang bật tại `/admin/feature-flags`.
11. **Waitlist & các route admin mới**: đăng ký waitlist trên PDP (khách đăng
    nhập hoặc vãng lai) → admin xử lý tại `/admin/waitlist`; xem thêm
    `/admin/loyalty`, `/admin/chat-leads`, `/admin/opportunities`,
    `/admin/reviews`, `/admin/analytics`.
12. **Catalogue tĩnh & bộ lọc client**: mở `/vehicles`, thử ô tìm kiếm/lọc danh
    mục (URL `?q=` chia sẻ được, back/forward hoạt động); HTML tĩnh vẫn chứa
    toàn bộ card cho crawler/no-JS.
13. **Feature flags & RAG**: `/admin/feature-flags` — các cờ RAG đang bật (cùng
    7 growth flag), trạng thái index tri thức và nút reindex toàn bộ kho tri thức.
14. **AI Sales Strategy**: vào `/admin/sales-strategy` xem KPI đánh giá/doanh số,
    bảng thống kê theo mẫu xe (1.144 đánh giá verified, 138 phản hồi), chủ đề
    tích cực/tiêu cực, top khuyến nghị chiến lược có bằng chứng; bấm **Phân tích
    sâu bằng AI** để gọi brief LLM (fallback quy tắc trung thực nếu provider lỗi).
15. **Chia sẻ 3D nhanh**: PDP chọn tab 3D — poster hiện ngay, Sketchfab được
    preconnect/warm sớm theo idle/pointer/focus; sau 6s có nút thử lại/mở
    Sketchfab, sau 30s fallback trực tiếp.
16. **Chi tiết đơn + thống kê + AI theo vai trò**: admin bấm bất kỳ dòng đơn nào
    ở `/admin` để mở drawer chi tiết đầy đủ (thanh toán, hoàn tiền, VIN, coupon,
    referral, trade-in, sổ cái, timeline); xem biểu đồ tại `/admin/analytics`,
    `/admin/finance`, `/admin/finance/owner` và hỏi panel **Phân tích bằng AI**.
    Seller vào `/seller/stats` xem dashboard biểu đồ + AI; khách vào
    `/me/stats` xem chi tiêu/đơn/hoàn tiền/coupon/loyalty + AI. Chạy
    `pnpm seed:order-details` (idempotent, cần `ALLOW_NON_LOCAL_SEED=1` khi trỏ
    API production) để bổ sung 15 đơn demo chi tiết đủ trạng thái/khuyến mãi.

## Lưu ý vận hành

- **Production database là Neon** (`project gentle-darkness-53130394`, branch
  `production`, region Singapore). Service Render `lacviet-ev-api` dùng
  `DATABASE_URL` = Neon direct endpoint và `DATABASE_URL_UNPOOLED` cùng giá trị;
  `startCommand` vẫn chạy `prisma migrate deploy` mỗi lần deploy (production
  hiện có 29 migration). Dữ liệu Render Postgres cũ (`lacviet-ev-db`, free tier
  hết hạn 2026-12-30) được giữ làm bản backup/rollback — production không còn
  ghi vào đó.
- **Seed production (6 script idempotent, chỉ bổ sung, không reset):**
  `pnpm seed:api` (promotion/coupon/banner/CMS/campaign/unit/slot qua admin HTTP
  API), `pnpm seed:orders` (khách + đơn đã thanh toán qua luồng checkout thật),
  `pnpm seed:reviews` (đánh giá verified từ đơn đủ điều kiện), `pnpm seed:growth`
  (600 growth session / 3.674 event / 12 garage draft / 15 price watch, ghi trực
  tiếp Prisma chỉ trong namespace `seed-growth-*`), `pnpm seed:community` (18
  waitlist + phản hồi chính thức cho 8 đánh giá đầu, namespace
  `seed-community-waitlist-*`, không ghi đè phản hồi đã có), và
  **`pnpm seed:reviews:bulk`** (+780 đánh giá verified cân bằng 65/mẫu xe, kèm
  780 bộ quote→order DELIVERED→payment→ledger namespace `seed-bulkrev-*`, 130
  phản hồi admin; chỉ tài khoản demo; idempotent, rerun skip toàn bộ). Các script
  đọc `DATABASE_URL`/`DATABASE_URL_UNPOOLED` từ shell hoặc file env (không đọc
  token deploy); đều hỗ trợ `--dry-run`/`--verify` (riêng growth/community có
  `--scale=N`). Mọi hàng đợi email (outbox) của dữ liệu seed đã đánh dấu xử lý.
- **KHÔNG chạy hướng dẫn reset seed trên production:** không chạy `pnpm db:seed`
  / `prisma/seed.ts` (script này xoá/tạo lại dữ liệu seed và chỉ chạy khi có
  `ALLOW_PRODUCTION_SEED=true`) và không chạy `pnpm db:push`. Chỉ dùng 5 script
  seed production ở trên để bổ sung dữ liệu còn thiếu.
- **Dữ liệu demo production đã kiểm chứng (2026-12-31):**
  235 users (222 CUSTOMER) · 13 mẫu xe · 26 trim · 544 unit · 1.321 đơn (998
  DELIVERED) · 1.610 thanh toán · 55 hoàn tiền · **1.144 đánh giá (138 phản hồi
  chính thức, avg 4.13)** · 244 lái thử · 209 lịch bảo dưỡng · 95 yêu cầu
  trade-in · 14 promotion · 24 coupon · 190 lượt dùng coupon · 11 chiến dịch ·
  242 newsletter · 494 tin nhắn chat · 19 waitlist · 1 chat lead · 1 lượt đổi
  voucher loyalty · 600 growth session · 3.674 growth event · 12 garage draft ·
  15 price watch. Không chạy monitor DB liên tục vào `/health` (xem lưu ý Neon
  CU bên dưới).
- **Phân tích tâm lý khách hàng**: `GET /admin/reviews/psychology` tổng hợp
  đánh giá đã mua theo từng mẫu xe (điểm trung bình, phân bố sao, tỷ lệ
  tích cực/tiêu cực theo từng mối quan tâm, trích dẫn ẩn danh). Cùng nội dung
  được index vào RAG dưới dạng tài liệu "Khách hàng nói gì về …?" nên trợ lý AI
  trả lời được câu hỏi về tâm lý khách hàng kèm trích dẫn tới mục đánh giá của
  xe. Nút reindex ở `/admin/feature-flags` nạp lại toàn bộ kho tri thức.

## Lưu ý bàn giao / giới hạn demo

- **Email thật đang bật qua Gmail SMTP relay:** API trên Render free không mở
  được cổng SMTP 25/465/587, nên outbox dùng `EMAIL_PROVIDER=relay` gọi HTTPS tới
  Vercel route `/api/email/relay` (xác thực bearer secret) để gửi qua Gmail SMTP
  bằng App Password. Địa chỉ gửi hiện là hộp thư Gmail (chưa có domain thương
  hiệu); giới hạn tần suất/deliverability phụ thuộc Gmail. Muốn chuyển sang
  Resend khi có domain đã xác minh chỉ cần đổi provider/env. Trang `/admin/emails`
  có hàng đợi email, gửi lại sự kiện lỗi (không gửi lại link reset mật khẩu), xem
  trước/gửi thử mẫu, thống kê mở/click (chỉ email khuyến mãi) và hủy nhận một
  chạm có chữ ký; `/me/profile` lưu ngày sinh để gửi ưu đãi sinh nhật.
- **Thanh toán chỉ ở sandbox demo:** `MOCK_PAYMENTS_ENABLED=true`, không có
  SDK/khoá riêng của VNPAY hay VietQR; nhãn provider vnpay/vietqr trong dữ liệu
  seed chỉ là lịch sử mô phỏng, mọi webhook đi qua
  `POST /api/v1/webhooks/payments/mock` (HMAC-SHA256, header `x-signature`).
  Chưa có cổng thanh toán thật.
- **Redis chưa cấu hình trên Render:** `REDIS_URL` không được đặt → API đơn
  instance dùng fallback in-process cho cache analytics/psychology, rate-limit
  và invalidation. Đặt `REDIS_URL` khi muốn bật shared cache/invalidation/rate
  limit giữa nhiều replica (health báo `redis: disabled|up|down`).
- **Thông tin đăng nhập demo là công khai trong repo:** cần đổi mật khẩu/tài
  khoản demo (hoặc tắt tài khoản demo) trước khi dùng cho mục đích công khai
  hoặc bên ngoài.
- **Cache trình duyệt admin an toàn:** response admin dùng `private, no-cache`
  + weak ETag/`If-None-Match` 304; mọi lần tái sử dụng đều chạy lại auth, role,
  feature-flag gate và handler nên không lộ dữ liệu sau logout/đổi quyền/tắt cờ.
- **Lọc `/vehicles` chạy sau hydration:** `/vehicles?q=` lọc client-side trên
  catalog tĩnh; crawler/no-JS nhận HTML tĩnh chưa lọc (đúng chủ đích, vẫn đủ
  card + JSON-LD) — không dùng URL lọc làm nội dung SEO riêng.
- **Hướng phát triển tùy chọn (chưa làm):** tích hợp SDK thanh toán thật,
  domain thương hiệu đã xác minh để thay Gmail/Resend, Redis replica/shared cho
  nhiều API instance.
- **Neon CU / tránh đốt quota:** Render health check đã chuyển sang
  `/api/v1/health/live` (không query DB); Prisma lazy connect; maintenance 60s
  chỉ chạy khi có traffic thật và tự dừng sau 2 phút không traffic để Neon ngủ
  sau 5 phút; `keep-api-warm` chỉ còn chạy tay trước demo. Không trỏ uptime
  monitor liên tục vào `/api/v1/health`; nếu cần monitor dùng `/health/live`.
  Không để local `apps/api/.env` trỏ vào Neon production khi chạy `pnpm dev`
  (worker sẽ poll DB liên tục) — dùng DB Docker local hoặc override env.
- **Render/Neon free tier:** sau ~15 phút không traffic API có thể cold start
  30–90 giây; web tự retry catalog (25s × 3 lần) và có nút thử lại không reload;
  trước demo nên chạy tay workflow `Warm API before demo` hoặc gọi
  `/api/v1/health/live` trước ~90 giây. Vercel Functions chạy `sin1`.
