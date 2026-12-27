# Tài khoản demo production — Lạc Việt EV

Tài liệu phục vụ demo đồ án: chứa URL production và tài khoản/mật khẩu của
mọi vai trò. Toàn bộ tài khoản dưới đây là **dữ liệu demo công khai** được
seed vào môi trường demo — không phải người dùng thật. Không ghi secret hạ
tầng (database password, token Render/Vercel, API key) vào tài liệu này.

## URL production

| Thành phần | URL |
| --- | --- |
| Website (storefront + admin) | https://lacviet-ev.vercel.app |
| API backend | https://lacviet-ev-api.onrender.com/api/v1 |
| Health check | https://lacviet-ev-api.onrender.com/api/v1/health |

Lưu ý: Render free tier ngủ sau ~15 phút không truy cập — lần tải đầu tiên
có thể mất 30–60 giây để cold start. Nên mở health check trước khi demo
vài phút.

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
- `/admin/test-drives` — vận hành lái thử: phễu booking → hoàn tất/vắng mặt → đơn hàng, tỷ lệ chuyển đổi theo đại lý/dòng xe, công suất slot, lịch sắp tới, danh sách booking có thao tác xác nhận hoàn tất/vắng mặt (audit + thông báo khách) và CSV
- `/admin/marketing-pacing` — nhịp ngân sách chiến dịch: tiến độ chi vs thời gian, dự báo chi cuối kỳ/vượt ngân sách, ROAS, cảnh báo, đề xuất tái phân bổ ngân sách, chuỗi 14 ngày và CSV
- `/admin/analytics` — doanh thu/đơn theo thời gian; `/admin/reviews` — kiểm duyệt đánh giá đã mua
- `/admin/trade-in` — hàng đợi định giá xe cũ: nhận việc, chuyển bước thẩm định, gửi offer credit, từ chối
- `/admin/dealers` — danh sách showroom + sửa `vrUrl` (`/vr/<id>` của chính showroom hoặc URL https 360° bên ngoài)
- `/admin/seo` — audit SEO nội dung CMS & danh mục xe: điểm tổng, cảnh báo metadata/trùng lặp/ảnh chia sẻ/nội dung mỏng, link sửa nhanh
- `/admin/assistant` — trợ lý AI cho quản trị (hỏi về số liệu 30 ngày, chính sách)
- `/admin/feature-flags` — bật/tắt RAG, xem trạng thái index tri thức, nút reindex
- `/admin/catalog`, `/admin/marketing`, `/admin/cms`, `/admin/sellers`, `/admin/audit`, `/admin/operations` — CRUD/duyệt tương ứng; `/seller` — KPI đại lý

### Khách hàng (CUSTOMER / người mua)

| Tài khoản | Mật khẩu | Ghi chú |
| --- | --- | --- |
| `customer@autonova.local` | `Customer123!` | Tài khoản khách cơ bản |
| `demo.customer001@autonova.local` … `demo.customer180@autonova.local` | `Customer123!` | 180 khách có lịch sử đơn/cọc/hoàn tiền/đánh giá/lái thử phong phú (đổi số 001–180) |
| `seed.customer.01@demo.lacviet.local` … `seed.customer.20@demo.lacviet.local` | `SeedDemo123!` | 20 khách thêm ngày 2026-12-27 bằng chính luồng checkout thật (báo giá → đơn → mock-pay): mỗi người 3 đơn đặt cọc 10% đã thanh toán, đủ để demo cohort/RFM và danh sách đơn dày hơn. Đổi số 01–20. |

Đường dẫn demo gợi ý:
- `/me` — tổng quan tài chính cá nhân, đơn hàng, thanh toán (thành công/thất bại/hết hạn), tư vấn AI cho người mua
- `/vehicles` → chọn xe → `/configurator` → checkout đặt cọc bằng mock payment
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
2. **Chatbot RAG**: không cần đăng nhập, hỏi "Thuê pin cao cấp giá bao nhiêu
   một tháng?" hoặc "Chính sách hoàn cọc thế nào?" — trả lời có trích nguồn
   kiến thức nội bộ.
3. **Người bán**: đăng nhập `demo.seller01@autonova.local` → `/seller` xem
   chỉ số showroom + hỏi AI ("Đơn nào đang chờ xử lý?") — câu trả lời chỉ
   chứa dữ liệu showroom đó.
4. **Admin**: đăng nhập `admin@autonova.local` → `/admin/finance` xem ma
   trận thanh toán (mock/VNPAY/VietQR × thành công/thất bại/hết hạn/hoàn),
   hàng đợi hoàn tiền, duyệt một refund, xem ROAS marketing → hỏi trợ lý AI
   admin tại `/admin/assistant`.
5. **Feature flags**: `/admin/feature-flags` — ba cờ RAG đang bật; trạng
   thái index tri thức và nút reindex.

## Lưu ý vận hành

- **Production database là Neon** (`project gentle-darkness-53130394`, branch
  `production`, region Singapore). Service Render `lacviet-ev-api` dùng
  `DATABASE_URL` = Neon direct endpoint và `DATABASE_URL_UNPOOLED` cùng giá trị;
  `startCommand` vẫn chạy `prisma migrate deploy` mỗi lần deploy. Dữ liệu Render
  Postgres cũ (`lacviet-ev-db`, free tier hết hạn 2026-12-30) được giữ làm bản
  backup/rollback cho tới ngày đó — production không còn ghi vào đó.
- Dữ liệu demo được seed **bổ sung** nhiều lần bằng ba script idempotent
  (`pnpm seed:api`, `pnpm seed:orders`, `pnpm seed:reviews`): chúng chỉ thêm
  bản ghi còn thiếu, không xoá dữ liệu cũ. Mọi hàng đợi email (outbox) của dữ
  liệu seed đã đánh dấu xử lý nên không phát sinh email thật.
- Thanh toán demo dùng mock gateway (`MOCK_PAYMENTS_ENABLED=true`) — không
  tiền thật, không có SDK/khoá riêng của VNPAY hay VietQR: nhãn provider
  vnpay/vietqr trong dữ liệu seed chỉ là lịch sử mô phỏng, mọi webhook đều
  đi qua `POST /api/v1/webhooks/payments/mock` (HMAC-SHA256, header `x-signature`).
- Nếu cần reset lại dữ liệu demo: chạy lại `pnpm seed:api` + `pnpm seed:orders`
  + `pnpm seed:reviews` là đủ (cả ba hội tụ theo khoá tự nhiên, không nhân bản),
  hoặc khôi phục bản backup trước seed.
- **Phân tích tâm lý khách hàng**: `GET /admin/reviews/psychology` tổng hợp
  đánh giá đã mua theo từng mẫu xe (điểm trung bình, phân bố sao, tỷ lệ
  tích cực/tiêu cực theo từng mối quan tâm, trích dẫn ẩn danh). Cùng nội dung
  được index vào RAG dưới dạng tài liệu "Khách hàng nói gì về …?" nên trợ lý AI
  trả lời được câu hỏi về tâm lý khách hàng kèm trích dẫn tới mục đánh giá của
  xe. Nút reindex ở `/admin/feature-flags` nạp lại toàn bộ kho tri thức.
