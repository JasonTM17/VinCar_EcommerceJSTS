# Lạc Việt EV — Nền Tảng Thương Mại Điện Tử Ô Tô Điện Thuần Việt

Hệ thống thương mại điện tử O2O xe điện Lạc Việt EV chuẩn nhận diện thương hiệu (`https://lacvietev.vn`): nghiên cứu danh mục → xem thông số kỹ thuật 3D → dự toán chi phí lăn bánh (ưu đãi thuế trước bạ 0%) → dự toán vay trả góp 8 năm → cấu hình xe cá nhân hóa → đăng ký lái thử tại showroom/tận nhà → đặt cọc trực tuyến.

---

## 🏛️ Kiến Trúc Thư Mục Chuẩn (Modular & Scalable)

Dự án tuân thủ cấu trúc **Monorepo** với phân chia module nghiệp vụ rõ ràng, tách bạch giữa UI Components, Core Logic, Types và Data Access.

```
AutoNova/
├── apps/
│   ├── api/                         # NestJS 11 REST API + Prisma 6
│   │   ├── src/<module>/            # auth, catalog, orders, payments, chat, rag,
│   │   │                            # cms, marketing, settlement, selling, …
│   │   └── prisma/                  # schema, migrations, seed data
│   ├── web/                         # Next.js 16 storefront + admin + seller
│   │   └── src/
│   │       ├── app/                 # (storefront), /admin, /seller routes
│   │       ├── components/          # Domain UI components
│   │       ├── hooks/               # React hooks
│   │       ├── lib/                 # API client, constants, helpers
│   │       └── types/               # Shared frontend types
│   └── worker/                      # Transactional outbox poller/dispatcher
├── packages/
│   ├── pricing/                     # Price, finance, promotion logic (TS)
│   ├── shared-js/                   # VND formatting + slug helpers (ESM)
│   └── outbox/                      # Transactional outbox primitives
├── archive/
│   ├── client/                      # Frozen pre-monorepo studio client
│   └── server/                      # Frozen pre-monorepo studio API
├── scripts/                         # Live e2e journeys + Windows stop helpers
├── docs/                            # Engineering, architecture, PRD, demo accounts
└── docker-compose.yml               # PostgreSQL (127.0.0.1:5434) & Redis
```

---

## 🚗 Danh Mục Dòng Xe Điện Lạc Việt EV Đã Tích Hợp

| Mẫu xe | Kiểu dáng | Số chỗ | Tầm di chuyển | Giá khởi điểm | Điểm nổi bật |
| --- | --- | --- | --- | --- | --- |
| **LV-Mini M4** | Mini 4 chỗ | 4 | 235 km | 240.000.000 ₫ | Xe đô thị nhỏ gọn, có lựa chọn thuê pin hoặc kèm pin |
| **LV-Cargo V9** | Xe tải van điện | 2 | 300 km | 245.000.000 ₫ | Tải trọng 900 kg, tối ưu cho vận hành doanh nghiệp |
| **LV-City H3** | Hatchback 5 chỗ | 5 | 310–355 km | 295.000.000 ₫ | Kích thước linh hoạt, chi phí sở hữu dễ tiếp cận |
| **LV-Urban C5** | CUV 5 chỗ | 5 | 410 km | 468.000.000 ₫ | Mẫu xe phổ thông cho gia đình trẻ, vận hành kinh tế |
| **LV-Sedan S3** | Sedan 5 chỗ | 5 | 430–495 km | 479.000.000 ₫ | Sedan điện cân bằng giữa tầm di chuyển và giá bán |
| **LV-Pickup P6** | Bán tải điện | 5 | 410–480 km | 620.000.000 ₫ | Bản Plus 365 HP, tăng tốc 0–100 km/h trong 5,5 giây |
| **LV-5 SUV** | SUV 5 chỗ | 5 | 420–440 km | 675.000.000 ₫ | SUV gia đình hiệu năng cao, công suất tới 349 HP |
| **LV-Trail X7** | SUV 4x4 địa hình | 5 | 460–520 km | 820.000.000 ₫ | Định hướng địa hình, bản Expedition 450 HP |
| **LV-Sport GT** | Coupe 2 chỗ | 2 | 480–540 km | 850.000.000 ₫ | Bản Plus AWD 450 HP, tăng tốc 0–100 km/h trong 3,1 giây |
| **LV-7 Prestige** | Flagship SUV 7 chỗ | 7 | 540–600 km | 950.000.000 ₫ | SUV 7 chỗ cao cấp, bản Plus 460 HP |
| **LV-Sedan S8** | SUV 5 chỗ | 5 | 457–471 km | 1.079.000.000 ₫ | Kích thước lớn, trang bị ADAS nâng cao |
| **LV-7 MPV** | MPV 7 chỗ | 7 | 602–626 km | 1.566.000.000 ₫ | MPV hạng sang với tùy chọn ghế cơ trưởng 6 chỗ |

---

## ⚡ Các Tính Năng & Nghiệp Vụ Chuẩn Lạc Việt EV

1. **Giao Diện & Nhận Diện Thương Hiệu Chuẩn:**
   - Logo cánh chim chữ V biểu tượng kết hợp hiệu ứng mạ kim loại sắc nét.
   - Bảng màu chủ đạo: Xanh hoàng gia Lạc Việt EV (`#003F87`), Xanh điện khí (`#00B4D8`), Xanh khung gầm (`#0B2545`), Nền trắng ngọc trai (`#F8FAFC`).
   - Font chữ tối ưu diacritic tiếng Việt: **Be Vietnam Pro** và font thông số kỹ thuật **Inter**.

2. **Dự Toán Chi Phí & So Sánh Tiết Kiệm (Cost Savings Calculator):**
   - Thanh trượt quãng đường (500 km – 5.000 km/tháng).
   - So sánh trực quan chi phí vận hành xe điện vs xe xăng cùng hạng (tiết kiệm đến hơn 30.000.000 ₫/năm ~ 65%).
   - Thống kê giảm phát thải CO2 và tương đương số cây xanh đóng góp cho môi trường.

3. **Dự Toán Chi Phí Lăn Bánh (On-Road Estimator):**
   - Áp dụng chính sách **0% Lệ phí trước bạ** dành riêng cho ô tô điện theo nghị định của Chính phủ Việt Nam.
   - Phí cấp biển số theo khu vực: Hà Nội & TP.HCM (20 triệu đồng), Tỉnh thành khác (1 triệu đồng).
   - Phí đăng kiểm, bảo trì đường bộ và bảo hiểm TNDS bắt buộc được tính toán chuẩn xác từ máy chủ.

4. **Dự Toán Vay Trả Góp 8 Năm (Finance Calculator):**
   - Gói ưu đãi *"Mãnh liệt Tinh thần Việt Nam"*: Vay tới 80% trong tối đa 8 năm (96 tháng).
   - Lãi suất ưu đãi cố định từ 5.0%/năm.
   - Bảng phân bổ lịch trả nợ từng tháng (gốc, lãi, dư nợ còn lại).

5. **Cấu Hình Xe Cá Nhân Hóa (Configurator) & Đặt Cọc Online (Checkout):**
   - Chọn dòng xe, phiên bản, màu sơn ngoại thất Lạc Việt chuẩn, phụ kiện thông minh.
   - Thông tin hợp đồng chủ xe: Họ tên, Số CCCD/Hộ chiếu, SĐT, Email, Địa chỉ.
   - Lựa chọn Showroom/Đại lý bàn giao xe trên toàn quốc.
   - Phương thức thanh toán: VNPAY-QR, Thẻ ATM nội địa, Thẻ quốc tế Visa/Mastercard.
   - Có thể áp dụng một báo giá thu cũ đổi mới đã chấp nhận như khoản giảm trực tiếp của đơn; hệ thống tính số tiền cọc sau khoản giảm, ngăn dùng trùng bằng giao dịch nguyên tử và hoàn lại khả năng sử dụng khi đơn bị hủy hoặc hết hạn giữ xe.
   - Xác nhận đơn hàng cọc tức thì với mã đơn hàng duy nhất và chứng nhận đặt cọc thành công.

6. **Mạng Lưới Showroom & Trạm Sạc V-GREEN Phủ Sóng Toàn Quốc:**
   - Bản đồ trạm sạc với 150.000+ cổng sạc phủ khắp 63 tỉnh thành.
   - Tìm kiếm showroom, xưởng dịch vụ 3S và trạm sạc siêu nhanh 360 kW.

7. **Đăng Ký Lái Thử Trực Tuyến:**
   - Chọn mẫu xe muốn lái thử, chọn đại lý gần nhất, ngày hẹn và khung giờ còn trống (giữ chỗ theo slot thực tế).
   - Tùy chọn lái thử tại Showroom hoặc mang xe đến tận nhà/cơ quan.

---

## 🚀 Khởi Động Nhanh (Local Development)

```bash
# 1. Khởi chạy cơ sở dữ liệu PostgreSQL & Redis
docker compose up -d db redis

# 2. Cài đặt các gói phụ thuộc
pnpm install

# 3. Seed dữ liệu xe điện Lạc Việt EV, Showroom & quy tắc phí lăn bánh
pnpm db:seed

# 4. Khởi chạy đồng thời API (cổng 4000) và Web Storefront (cổng 3000)
pnpm dev
```

Truy cập:
- Trang chủ Lạc Việt EV: **http://localhost:3000**
- Cấu hình & Đặt cọc: **http://localhost:3000/configurator**
- Dự toán lăn bánh: **http://localhost:3000/on-road**
- Vay trả góp: **http://localhost:3000/finance**
- Đăng ký lái thử: **http://localhost:3000/test-drive**
- Showroom & Trạm sạc: **http://localhost:3000/dealers**
- Swagger API Docs: **http://localhost:4000/docs**

---

## 🤖 Native RAG AI (Chatbot Tư Vấn + Trợ Lý Quản Trị)

Toàn bộ pipeline RAG chạy **native trong repo** — không vector DB ngoài, không embedding API bên thứ ba:

- **Embedding native**: text được fold tiếng Việt (không phân biệt dấu), tách đặc trưng unigram/bigram + char n-gram, hash FNV-1a thành vector 384 chiều chuẩn hóa L2, lưu trong PostgreSQL (`RagChunk.embedding`). Deterministic — restart không làm mất chỉ mục.
- **Hybrid retrieval**: `0.65 × cosine + 0.35 × lexical IDF`, giới hạn 2 chunk/tài liệu, ngưỡng tin cậy — dưới ngưỡng chatbot giữ nguyên câu trả lời rule-based cũ.
- **CMS Live**: publish/unpublish/restore/archive trang CMS → chỉ mục kiến thức cập nhật **ngay lập tức** theo event (không cần redeploy); TTL reconcile cho catalog + nút "Dựng lại" trong admin.
- **Feature flags**: `RAG_CHAT_ENABLED` và `RAG_ADMIN_ASSISTANT_ENABLED` là các dòng `FeatureFlag` trong DB, bật/tắt **live** từ trang quản trị `Feature flags` (cache đọc 5 giây, mỗi lần đổi được audit log). Tắt flag = chatbot quay về đúng hành vi cũ.
- **Generation**: đặt `DEEPSEEK_API_KEY` để có câu trả lời LLM tiếng Việt (DeepSeek `deepseek-chat`, tương thích OpenAI) có trích dẫn `[n]`; key legacy `LONGCAT_API_KEY` vẫn được dùng nếu DeepSeek bỏ trống; không có key nào thì tự động dùng chế độ **trích xuất deterministic** từ các chunk đã truy hồi — vẫn có citations đầy đủ.
- **Chatbot**: câu trả lời RAG kèm **citations** (link về trang CMS/xe) hiển thị trong widget chat; suggestions/actions/thẻ xe vẫn do rule engine cung cấp.
- **Trợ lý quản trị** (`/admin/assistant`, ADMIN only): hỏi câu kinh doanh → trả lời dựa trên retrieval kiến thức + **snapshot số liệu live 30 ngày** (đơn hàng, tồn kho, hoàn cọc chờ duyệt, marketing spend vs giá trị quy đổi…), có citations, lưu lịch sử + audit.

Quản trị: `/admin/assistant` (Trợ lý AI) và `/admin/feature-flags` (Feature flags + trạng thái chỉ mục RAG). Kiểm thử e2e: `node scripts/e2e-rag.mjs` (chứng minh đầy đủ flag toggle → CMS publish → chatbot trả lời grounded ngay → tắt flag → legacy).

## ⚙️ Biến Môi Trường Khi Chạy Production

- `DATABASE_URL` — **bắt buộc** (chuỗi kết nối PostgreSQL); API và worker sẽ không khởi động nếu thiếu.
- `JWT_SECRET` và `PAYMENT_WEBHOOK_SECRET` — giá trị mặc định không an toàn (`dev-secret` / `mock-secret`) chỉ được chấp nhận khi `NODE_ENV` đúng bằng `development` hoặc `test`; mọi giá trị khác (`production`, `prod`, hoặc **không đặt**) đều bị `assertRequiredEnv` từ chối khởi động. Dev local vì vậy cần `NODE_ENV=development` trong `apps/api/.env` (xem `apps/api/.env.example`); production bắt buộc secret thật.
- `MOCK_PAYMENTS_ENABLED` — nút gạt thanh toán demo/sandbox **chỉ có tác dụng ở production**: ngoài production endpoint mock-pay luôn sẵn dùng; ở production endpoint này 404 trừ khi biến được đặt đúng `'true'`. Để trống/tắt khi vận hành thanh toán thật.
- `WEB_ORIGIN` — danh sách origin storefront được phép qua CORS, phân tách bằng dấu phẩy (mặc định `http://localhost:3000`).
- `API_INTERNAL_URL` — tùy chọn, chỉ đọc phía server Next.js; base URL API cho server-side fetch và sitemap, ghi đè `NEXT_PUBLIC_API_URL` ở server khi đường nội bộ khác URL public. Trình duyệt vẫn chỉ dùng `NEXT_PUBLIC_API_URL`.
- `BLOB_READ_WRITE_TOKEN` — tùy chọn, chỉ đọc phía server Next.js (web/Vercel, **không** phải API Render); token read-write của Vercel Blob store cho tính năng tải ảnh xe thu cũ trực tiếp từ điện thoại. Fail-closed: thiếu biến thì route `POST /api/uploads/trade-in` trả 503 và form thu cũ tự xuống chế độ dán đường dẫn ảnh thủ công như trước — không có upload giả. Khi deploy Vercel có Blob store kết nối project thì biến được inject tự động; trình duyệt upload thẳng lên Blob bằng client token ngắn hạn do server ký (ràng buộc JPEG/PNG/WebP, tối đa 5MiB, hết hạn 10 phút, không ghi đè), server xác thực magic bytes sau upload trước khi URL được chấp nhận. Hợp đồng API không đổi: `photos` vẫn là mảng URL.
- `REDIS_URL` — hiện **reserved/infra-only**: `render.yaml` có thể cấp biến này cho topology có Redis, nhưng code API/worker/web hiện không đọc nó; đổi giá trị không làm runtime thay đổi.
- `TRUST_PROXY` — cấu hình trusted proxy của Express; mặc định `1` ở production và tắt ngoài production.
- `SWAGGER_ENABLED` — chỉ đặt `true` nếu thực sự muốn mở `/docs` ở production; ngoài production `/docs` luôn bật.
- `MAINTENANCE_ENABLED` / `MAINTENANCE_INTERVAL_MS` — vòng maintenance nhúng trong API. Production mặc định bật, mỗi 15s–5 phút (mặc định 60s) giải phóng giữ chỗ hết hạn và dispatch outbox một cách nguyên tử; có thể tắt khi vận hành worker riêng.
- `PORT` — cổng lắng nghe của API (mặc định `4000`).
- `OUTBOX_POLL_MS` — chu kỳ poll của worker outbox tính bằng ms (mặc định `15000`, cộng thêm jitter ngẫu nhiên nhỏ mỗi lượt).
- `EMAIL_ENABLED`, `RESEND_API_KEY`, `EMAIL_FROM` — gửi email giao dịch qua HTTPS API của Resend. Ở `development`/`test`, có thể để tắt: email chỉ được ghi log dạng no-op. Ngoài hai môi trường đó, boot cảnh báo nếu `EMAIL_ENABLED` không phải true và việc gửi fail-closed (event outbox ở lại trạng thái retryable); bật `EMAIL_ENABLED=true` mà thiếu `RESEND_API_KEY` hoặc `EMAIL_FROM` là lỗi cấu hình lúc khởi động. Mỗi lần gửi dùng `Idempotency-Key` ổn định theo outbox event id để retry không nhân đôi email.
- `DEEPSEEK_API_KEY` — tùy chọn; bật sinh câu trả lời LLM cho cả hai bề mặt RAG (chatbot + trợ lý quản trị) qua endpoint tương thích OpenAI của DeepSeek. Có thể chỉnh `DEEPSEEK_MODEL` (mặc định `deepseek-chat`), `DEEPSEEK_BASE_URL`, `DEEPSEEK_TIMEOUT_MS` (3–15s, mặc định 12s).
- `LONGCAT_API_KEY` — tùy chọn; chỉ dùng cho recommendations và làm fallback của RAG khi `DEEPSEEK_API_KEY` bỏ trống. Thiếu cả hai key, RAG tự chuyển sang chế độ trích xuất deterministic với citations như nhau.
- `RAG_CHAT_ENABLED` / `RAG_ADMIN_ASSISTANT_ENABLED` — tùy chọn; chỉ đặt giá trị khởi tạo khi seed cho hai feature flag (`true`/`false`). Bật/tắt runtime thực hiện qua trang quản trị Feature flags.
- `RAG_ROLE_CONSULT_ENABLED` — tùy chọn; giá trị khởi tạo khi seed cho feature flag tư vấn AI của người mua/người bán (`POST /consult/buyer`, `/consult/seller`). Runtime vẫn do trang Feature flags quyết định.
- `RAG_CHAT_OVERRIDE_SCORE` — ngưỡng hybrid score chặt hơn để RAG được thay câu trả lời rule-based vốn đã có thẻ xe/lời chào, chặn 0.15–0.9 (mặc định 0.30). Câu hỏi chính sách/hỗ trợ không thuộc nhóm đó vẫn dùng ngưỡng nền cố định 0.15.
- `RAG_TOP_K` — số chunk truy hồi mỗi câu trả lời, chặn 1–8 (mặc định 4).
- `RAG_REINDEX_TTL_MS` — chu kỳ reconcile toàn bộ chỉ mục, chặn 5s–10 phút (mặc định 60s); publish CMS luôn re-index tức thì bất kể giá trị này.
- `AUTH_RATE_LIMIT` — số request auth tối đa mỗi IP/phút cho đăng ký + đăng nhập (mặc định 60).
- `CHAT_RATE_LIMIT` — số tin nhắn chat tối đa mỗi IP/phút (mặc định 20; giá trị không phải số nguyên dương quay về 20).
- `ASSISTANT_RATE_LIMIT` — số request consult tối đa mỗi IP/phút cho trợ lý admin và buyer/seller consult, chặn 1–60 (mặc định 10).

## 🚀 Deploy Production

Credential deploy nằm trong root `.env` (đã gitignore, không bao giờ commit): `VERCEL_TOKEN` cho web, `RENDER_API_KEY` cho API/worker.

**1. Self-host bằng Docker Compose** — copy `.env.prod.example` thành `.env.prod` (không commit), điền đủ biến, rồi chạy với project riêng để không đụng volume dev:

```bash
docker compose -p autonova-prod -f docker-compose.prod.yml --env-file .env.prod up -d --build
# kiểm tra:
curl http://127.0.0.1:4000/api/v1/health && curl http://127.0.0.1:3000/
```

`docker-compose.prod.yml` bắt buộc (`:?`) các biến `DB_PASSWORD`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `WEB_ORIGIN`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL` — thiếu là fail-fast ngay lúc `config`. `NEXT_PUBLIC_*` phải truyền bằng build arg vì bị inline vào client bundle lúc build. Volume `pgdata` được đặt tên riêng (`autonova_prod_pgdata`) để không reuse volume dev.

**2. Web lên Vercel** — project kết nối GitHub repo với Root Directory `apps/web` (root `vercel.json` đã bị xoá cố ý vì xung đột với setting này), set env project: `NEXT_PUBLIC_API_URL` = URL public của API trên Render, `NEXT_PUBLIC_SITE_URL` = URL Vercel của web. Muốn bật tải ảnh thu cũ trực tiếp thì tạo thêm Blob store trong cùng project (Vercel tự inject `BLOB_READ_WRITE_TOKEN`); không có store thì form vẫn hoạt động bình thường ở chế độ dán đường dẫn. Deploy:

```bash
set -a; . ./.env; set +a   # nạp VERCEL_TOKEN
cd apps/web && vercel --prod --yes
```

**3. API + worker lên Render** — dùng `render.yaml` (Blueprint) hoặc tạo tay: Web Service `autonova-api` (Dockerfile `apps/api/Dockerfile`, context = root, `healthCheckPath: /api/v1/health`, pre-deploy `pnpm --filter @autonova/api exec prisma migrate deploy`) và Background Worker `autonova-worker` (`apps/worker/Dockerfile`), kèm Render Postgres + Redis. Env bắt buộc: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `WEB_ORIGIN` (đúng origin Vercel), `MAINTENANCE_ENABLED=false` cho API vì đã chạy worker riêng. Trigger deploy bằng API key:

```bash
curl -X POST "https://api.render.com/v1/services/<service-id>/deploys" \
  -H "Authorization: Bearer $RENDER_API_KEY" -H "Content-Type: application/json" -d '{}'
```

Ràng buộc chéo: `WEB_ORIGIN` (Render) phải khớp origin Vercel và `NEXT_PUBLIC_API_URL` (Vercel, build-time) phải là URL public của Render — một trong hai là `localhost` thì toàn bộ storefront prod lỗi CORS/404.

**Production hiện tại (thực tế đang chạy):** API ở Render service `lacviet-ev-api` (`https://lacviet-ev-api.onrender.com`, Docker deploy từ `apps/api/Dockerfile`, auto-deploy khi push `main`) với maintenance loop nhúng in-process — **không** chạy worker service riêng và không dùng Redis ở topology một-instance này (outbox dispatch in-process đã đủ, xem `main.ts`); storefront ở Vercel project `lacviet-ev` (`https://lacviet-ev.vercel.app`, git-connected, Root Directory `apps/web`, cũng auto-deploy khi push `main`). Env production: Render có `DATABASE_URL`, `JWT_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `DEEPSEEK_API_KEY`, `NODE_ENV=production`, `WEB_ORIGIN=https://lacviet-ev.vercel.app`; Vercel có `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_SITE_URL`. Vì vậy **một lần push `main` deploy đồng thời cả hai đầu** — hãy chắc gates xanh trước khi push. Blueprint `render.yaml` bên trên mô tả topology đầy đủ (API + worker + Redis) cho khi cần scale ngang.

## 🔒 Bảo Mật

- Mọi response của API đều đi qua middleware `securityHeaders` (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, CSP); tự bật thêm HSTS (`Strict-Transport-Security`) khi `NODE_ENV=production`.
- Webhook thanh toán được xác minh bằng chữ ký HMAC-SHA256 trên raw body (header `x-signature`, khóa `PAYMENT_WEBHOOK_SECRET`).
- Rate limiting toàn cục (mặc định 600 request/phút/IP, chặt hơn ở endpoint auth/chat); bản lưu in-memory theo từng process — sau reverse proxy cần cấu hình trusted proxy, còn nhiều replica API thì cần shared throttle storage.
- Schema Prisma được đính kèm sẵn các `@@index` trên các đường FK/truy vấn nóng (ví dụ `OutboxEvent(status, createdAt)`, `Notification(userId, read, createdAt)`, orders/payments theo `status` + `createdAt`) để các truy vấn thường dùng không phải quét toàn bảng.

## 🧾 Worker Outbox

Worker chuyên trách (`apps/worker`) hoặc maintenance loop nhúng của API đều poll `dispatchOutbox` mỗi chu kỳ cấu hình với jitter ngẫu nhiên nhỏ và một in-flight guard nên các lượt poll không bao giờ chồng lấn; timer poll được xóa khi nhận SIGTERM/SIGINT. `dispatchOutbox` claim từng event bằng một `updateMany` nguyên tử (PENDING → PROCESSING chỉ khi row vẫn còn PENDING) nên nhiều worker hoặc admin dispatch đồng thời không thể gửi trùng notification; claim bị bỏ quên (worker crash) sẽ được reclaim về PENDING sau một lease (mặc định 5 phút).

---

## ✅ Kiểm Thử & Đảm Bảo Chất Lượng

```bash
pnpm typecheck   # Kiểm tra kiểu TypeScript nghiêm ngặt trên toàn bộ monorepo (0 lỗi)
pnpm test        # Chạy toàn bộ unit test (API, Storefront, Pricing domain)
pnpm build       # Build production cho toàn bộ workspace (bao gồm prisma generate)
```
